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
 * Most texts that are kept. Almost all statements are fixed text; a list in
 * `IN (?, ?, …)` makes a text for each length, and a database that sees many
 * of them must not grow without bound. Beyond the limit a statement is
 * compiled for the call, as before.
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

  private readonly connection: Db;

  constructor(connection: Db) {
    this.connection = connection;
  }

  prepare = (query: string): Statement => {
    const known = this.kept.get(query);
    if (known) return known;
    const statement = this.connection.prepare(query);
    if (this.kept.size >= MAX_KEPT) return statement;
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
      this.modes.set(label, statement);
    }
    return statement;
  }

  /** `mode` as the connection has it, on a statement of its own. */
  private change(query: string, mode: Mode, toggle: boolean[]): Statement {
    const original = this.originals.get(`${mode}\0${query}`);
    if (!original) throw new Error(`A statement of ${query} was not kept.`);
    return Reflect.apply(original, this.connection.prepare(query), toggle);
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
    const bind = statement.bind;
    Reflect.defineProperty(statement, 'bind', {
      value: (...values: unknown[]) =>
        Reflect.apply(bind, this.connection.prepare(query), values),
    });
  }
}

/**
 * `connection`, with a `prepare` that keeps its statements by their text. It
 * is an object with the connection as its prototype: everything else
 * (`transaction`, `exec`, `pragma`, `inTransaction` …) is the connection's own.
 */
export function withKeptStatements(connection: Db): Db {
  const view: Db = Object.create(connection);
  const { prepare } = new Kept(connection);
  Reflect.defineProperty(view, 'prepare', { value: prepare });
  return view;
}
