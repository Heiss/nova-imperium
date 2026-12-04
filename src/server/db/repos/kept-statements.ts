// The prepared statements of the repositories, kept for the life of the
// database (#480, D1; owner, 2026-11-28). `better-sqlite3` compiles the SQL
// text again at every `prepare`: 1,830 compilations and about 27 of the 38 ms
// of one `stateFor` (the audit of 2026-11-28). The repositories are built once
// on a connection (`repositories`, `make`), so they get this view of it: its
// `prepare` answers the same statement for the same text, compiled on its
// first use; everything else is the connection itself.
import type { Statement } from 'better-sqlite3';
import type { Db } from '../database.ts';

/**
 * Most texts that are kept. All statements of the repositories are of fixed
 * text or of a few fixed ones (the `IN (?, ?, …)` list of `rounds.ts` has the
 * length of `EVENT_KIND`), so the limit is only a guard: a text built per
 * input must not make the cache grow without bound. Beyond the limit a
 * statement is compiled for the call, as before.
 */
const MAX_KEPT = 2000;

/**
 * The calls that change a statement itself. A shared statement must not change
 * for the next caller, so each of them answers the statement in that mode, kept
 * once for the text too (`pluck()` is the common one); `bind` makes a statement
 * of its own every time.
 */
const MODES = ['pluck', 'raw', 'expand', 'safeIntegers'] as const;
type Mode = (typeof MODES)[number];

type Toggle = (this: Statement, ...toggle: boolean[]) => Statement;

/** The statements of one connection by their text. */
class Kept {
  private readonly kept = new Map<string, Statement>();
  private readonly modes = new Map<string, Statement>();
  /**
   * What each mode did on a statement before this view changed it, applied to
   * a statement of its own: a connection that keeps statements itself (the
   * cache of the tests) answers the same object for the same text, and its
   * `mode` is then the one to call, not the one this view put there.
   */
  private readonly originals = new Map<string, Toggle>();
  private readonly binds = new Map<string, Statement['bind']>();

  private readonly connection: Db;
  private readonly limit: number;

  constructor(connection: Db, limit: number) {
    this.connection = connection;
    this.limit = limit;
  }

  prepare = (query: string): Statement => {
    const known = this.kept.get(query);
    if (known) return known;
    const statement = this.connection.prepare(query);
    if (this.kept.size >= this.limit) return statement;
    this.guard(query, statement);
    this.kept.set(query, statement);
    return statement;
  };

  /** The statement of `query` in `mode`, compiled once and then shared. */
  private inMode(query: string, mode: Mode): Statement {
    const label = `${mode}\0${query}`;
    let statement = this.modes.get(label);
    if (!statement) {
      statement = this.change(query, mode, []);
      this.shut(query, mode, statement);
      this.modes.set(label, statement);
    }
    return statement;
  }

  /** `mode` as the connection has it, on a statement of its own. */
  private change(
    query: string,
    mode: Mode,
    toggle: boolean[],
    from: Statement = this.connection.prepare(query),
  ): Statement {
    const original = this.originals.get(`${mode}\0${query}`);
    if (!original) throw new Error(`A statement of ${query} was not kept.`);
    return Reflect.apply(original, from, toggle);
  }

  /** `bind` as the connection has it, on `from`. */
  private bound(query: string, from: Statement, values: unknown[]): Statement {
    const bind = this.binds.get(query);
    if (!bind) throw new Error(`A statement of ${query} was not kept.`);
    return Reflect.apply(bind, from, values);
  }

  /** The calls that change a statement answer a kept one or one of their own. */
  private guard(query: string, statement: Statement): void {
    for (const mode of MODES) {
      this.originals.set(`${mode}\0${query}`, statement[mode]);
      Reflect.defineProperty(statement, mode, {
        value: (...toggle: [] | [boolean]) =>
          toggle.length === 0
            ? this.inMode(query, mode)
            : this.change(query, mode, toggle),
      });
    }
    this.binds.set(query, statement.bind);
    Reflect.defineProperty(statement, 'bind', {
      value: (...values: unknown[]) =>
        this.bound(query, this.connection.prepare(query), values),
    });
  }

  /**
   * A statement kept for `mode` is shared, so a further call that changes it
   * (`pluck()` and then `raw()`) answers a statement of its own that has the
   * mode and the change, and the shared one stays as it is (review of #699).
   */
  private shut(query: string, mode: Mode, statement: Statement): void {
    for (const next of MODES)
      Reflect.defineProperty(statement, next, {
        value: (...toggle: [] | [boolean]) =>
          this.change(query, next, toggle, this.change(query, mode, [])),
      });
    Reflect.defineProperty(statement, 'bind', {
      value: (...values: unknown[]) =>
        this.bound(query, this.change(query, mode, []), values),
    });
  }
}

/**
 * `connection`, with a `prepare` that keeps its statements by their text. It
 * is an object with the connection as its prototype: everything else
 * (`transaction`, `exec`, `pragma`, `inTransaction` …) is the connection's own.
 */
export function withKeptStatements(
  connection: Db,
  limit: number = MAX_KEPT,
): Db {
  const view: Db = Object.create(connection);
  const { prepare } = new Kept(connection, limit);
  Reflect.defineProperty(view, 'prepare', { value: prepare });
  return view;
}
