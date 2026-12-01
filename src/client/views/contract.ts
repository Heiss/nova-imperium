// The contract of a client view (okf/architecture/patterns.md, section 16;
// #317). A view registers itself in its own module of this folder, exported
// under the fixed name `clientViews`; the list of all of them is generated
// (scripts/gen-features.ts, views.gen.ts), so `mount.ts` and `index.ts` name
// no new view and a new one edits no shared place.
import type { RoundRules } from '../../core/round.ts';
import type { GameState } from '../logic/types.ts';
import type { V } from './common.ts';

/** A mounted Svelte view: its name, its update (a list follows the state) and how to take it down. */
export interface Mounted {
  view: string;
  update?: (v: V) => void;
  destroy: () => void;
}

/** Mounts a Svelte view into the target. */
export type Mount = (target: HTMLElement, v: V) => Omit<Mounted, 'view'>;

/** Whether a view is offered in the round, to an admin or a player (#373). */
export type Offered = (round: RoundRules, admin: boolean) => boolean;

/** The place of a view in the menu (the sidebar, and „Mehr“ of a phone). */
export interface MenuItem {
  /**
   * The place among all entries: ascending, each number once. The entries of
   * today stand at 10 (Übersicht), 20 (Gebäude), 30 (Rohstoffe), 40
   * (Marktplatz), 50 (Forschung), 60 (Schiffsschmiede), 70 (Verteidigung),
   * 80 (Flotte), 90 (Sternenkarte), 100 (Nachrichten), 110 (Highscore),
   * 120 (Gilden), 130 (Freunde), 140 (Achievements), 150 (Neuigkeiten),
   * 160 (Lexicanum), 170 (Optionen), 180 (Admin); take a free number between.
   */
  order: number;
  /** The German label; a function when it depends on the round. */
  label: string | ((round: RoundRules) => string);
  /** A divider line before the entry. */
  divider?: boolean;
}

/** What the mark of a menu entry is computed from (#426). */
interface HintSource {
  state: GameState;
  /** The unread reports and private messages. */
  unread: number;
}

/**
 * The mark of a menu entry (#426): `mark` gives a short line, or nothing. It
 * replaces a completed upgrade, order or flight of the same view, or, with
 * `join`, follows it after „ · “ (only „Flotte“, as before #426).
 */
export interface Hint {
  mark: (source: HintSource) => string | undefined;
  join?: boolean;
}

/** The place of a view in the bottom tab bar of a phone. */
export interface Tab {
  /** The place among the tabs: ascending, each number once. */
  order: number;
  /** The label where it differs from the menu („Bauen“). */
  label?: string;
}

/** One view; a module exports `clientViews`, a list of these. */
export interface ClientView {
  /** The name of the view: its address, `data-view` and the key of the state of the page. */
  key: string;
  /** A Svelte view: how it is mounted. Exactly one of `mount` and `html`. */
  mount?: Mount;
  /** A view still drawn as an HTML string. */
  html?: (v: V) => string;
  /** Mounted anew on every render, as its HTML was rendered anew (#118). Only with `mount`. */
  anew?: boolean;
  /**
   * Mounted anew by a fresh render only (another view, a step of the page);
   * any other render keeps it and hands it the view state (`update`), so its
   * fields stay the same elements with their selection and caret (#352).
   * Only with `mount`, never with `anew`.
   */
  fresh?: boolean;
  /**
   * Whether the view is offered (default: always): a view that is not has no
   * menu entry, no tab and no address, and is not mounted (#373). The one
   * rule for the menu, the tabs, the address and the fallback of the mount.
   */
  offered?: Offered;
  /**
   * The switches of the round the view belongs to (owner, 2026-12-01, #579):
   * it is offered while one of them is on, the same rule as `offered`; a view
   * has one or the other. A view without either is core or waits for its
   * switch (src/core/core-features.ts).
   */
  switch?: string | readonly string[];
  /**
   * The parameters of its address (`&name=…`, #379), in the order `go` takes
   * their values: kept on its own address only, dropped on every other.
   */
  address?: readonly string[];
  /** The entry in the menu; a view without one is reached by a link only. */
  menu?: MenuItem;
  /** The line icon (an `<svg>` string) of the menu entry and the tab. */
  glyph?: string;
  /** The mark of its menu entry (#426): what is new or waiting there. */
  hint?: Hint;
  tab?: Tab;
}
