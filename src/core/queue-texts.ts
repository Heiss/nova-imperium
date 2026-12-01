// The texts of a busy queue (#581; owner, 2026-12-01: one table of texts per
// check code in core). A code of `buildErrors`, `demolitionErrors` or
// `researchErrors` that waits for a queue has two wordings on purpose: the
// refusal of the server and of a dialog is a sentence, the note in a list a
// short line. Every table that shows such a code takes it from here
// (src/test/queue-texts.test.ts).
import type { BuildError, ResearchError } from './economy-checks.ts';

/** The codes of building and demolishing that wait for a queue. */
export type BuildBusy = Extract<BuildError, 'busy' | 'yardBusy' | 'labBusy'>;

/** The codes of research that wait for a queue. */
export type ResearchBusy = Extract<ResearchError, 'busy' | 'labUpgrading'>;

/** The refusals: the server, the dialog of a demolition. */
export const BUILD_BUSY_REFUSAL: Readonly<Record<BuildBusy, string>> = {
  busy: 'Es wird bereits gebaut.',
  yardBusy: 'Die Schiffsschmiede arbeitet gerade.',
  labBusy: 'Das Scholarium forscht gerade.',
};
export const RESEARCH_BUSY_REFUSAL: Readonly<Record<ResearchBusy, string>> = {
  busy: 'Es wird bereits geforscht.',
  labUpgrading: 'Das Scholarium wird ausgebaut.',
};

/** The notes: the lists of buildings and research, the list of requirements. */
export const BUILD_BUSY_NOTE: Readonly<Record<BuildBusy, string>> = {
  busy: 'Bauschleife belegt',
  yardBusy: 'Schiffsschmiede arbeitet gerade',
  labBusy: 'Scholarium forscht gerade',
};
export const RESEARCH_BUSY_NOTE: Readonly<Record<ResearchBusy, string>> = {
  busy: 'Es wird bereits geforscht',
  labUpgrading: 'Scholarium wird ausgebaut',
};

/**
 * The note of a busy lab in the list of requirements, which has said it
 * with the article since #64 while the list of buildings says it without;
 * kept until the owner chooses one wording (#581, open question).
 */
export const NEEDS_LAB_BUSY = 'Das Scholarium forscht gerade';
