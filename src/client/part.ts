// The contract of a start part of the client (#614, owner, 2026-12-01). A
// module that has something to start when the page loads exports it under the
// fixed name `clientPart`, a part or a list of parts. The list of all parts is
// generated (scripts/gen-features.ts, parts.gen.ts), and bootstrap.ts walks it
// by ascending `order`, so main.ts and bootstrap.ts name no module and a new
// part edits no shared place. The order is stated by the module that owns the
// part; a test pins it (bootstrap.test.ts).

/** One thing the page starts: a number for its place, a name, and the start. */
export interface ClientPart {
  /** The place among all parts, ascending; a number is used once. */
  order: number;
  /** A unique name, for the error that names two parts of one order. */
  name: string;
  /** Starts the part; the last one (boot) may start work that goes on. */
  start: () => void;
}

/** What a module exports as `clientPart`. */
export type ClientParts = ClientPart | readonly ClientPart[];
