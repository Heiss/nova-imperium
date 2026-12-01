// The texts of a busy queue (#581): every table that shows a code waiting
// for a queue takes its words from src/core/queue-texts.ts, the refusals as
// sentences, the notes as short lines.
import { describe, expect, it } from 'vitest';
import { DEMOLITION_NOTE } from '../client/logic/demolition.ts';
import {
  BUILD_WAITS as LIST_BUILD,
  RESEARCH_WAITS as LIST_RESEARCH,
} from '../client/logic/catalog-list.ts';
import {
  BUILD_BUSY_NOTE,
  BUILD_BUSY_REFUSAL,
  NEEDS_LAB_BUSY,
  RESEARCH_BUSY_NOTE,
  RESEARCH_BUSY_REFUSAL,
} from '../core/queue-texts.ts';
import {
  BUILD_WAITS as NEEDS_BUILD,
  RESEARCH_WAITS as NEEDS_RESEARCH,
} from '../core/requirements.ts';
import { BUILD_ERROR, RESEARCH_ERROR } from '../server/game/actions.ts';
import { DEMOLITION_ERROR } from '../server/game/demolition.ts';

/** The entries of `table` under the keys of `core`. */
const part = <T>(table: Partial<Record<string, T>>, core: object) =>
  Object.fromEntries(Object.keys(core).map((k) => [k, table[k]]));

/** The text of a note of the lists of buildings and research. */
const words = (
  table: Partial<Record<string, { text?: string }>>,
  core: object,
) => Object.fromEntries(Object.keys(core).map((k) => [k, table[k]?.text]));

describe('the texts of a busy queue (#581)', () => {
  it('refuse building and demolishing with the same sentences, on the server and in the dialog', () => {
    for (const table of [BUILD_ERROR, DEMOLITION_ERROR, DEMOLITION_NOTE])
      expect(part(table, BUILD_BUSY_REFUSAL)).toEqual(BUILD_BUSY_REFUSAL);
    expect(part(RESEARCH_ERROR, RESEARCH_BUSY_REFUSAL)).toEqual(
      RESEARCH_BUSY_REFUSAL,
    );
  });

  it('note a busy queue in the lists with the same short lines', () => {
    expect(words(LIST_BUILD, BUILD_BUSY_NOTE)).toEqual(BUILD_BUSY_NOTE);
    expect(words(LIST_RESEARCH, RESEARCH_BUSY_NOTE)).toEqual(
      RESEARCH_BUSY_NOTE,
    );
    expect(NEEDS_RESEARCH).toEqual(RESEARCH_BUSY_NOTE);
    // The list of requirements says the lab with its article (open question).
    expect(NEEDS_BUILD).toEqual({
      ...BUILD_BUSY_NOTE,
      labBusy: NEEDS_LAB_BUSY,
    });
  });

  it('keeps the wordings the players know', () => {
    expect(BUILD_BUSY_REFUSAL).toEqual({
      busy: 'Es wird bereits gebaut.',
      yardBusy: 'Die Schiffsschmiede arbeitet gerade.',
      labBusy: 'Das Scholarium forscht gerade.',
    });
    expect(RESEARCH_BUSY_REFUSAL).toEqual({
      busy: 'Es wird bereits geforscht.',
      labUpgrading: 'Das Scholarium wird ausgebaut.',
    });
    expect(BUILD_BUSY_NOTE).toEqual({
      busy: 'Bauschleife belegt',
      yardBusy: 'Schiffsschmiede arbeitet gerade',
      labBusy: 'Scholarium forscht gerade',
    });
    expect(RESEARCH_BUSY_NOTE).toEqual({
      busy: 'Es wird bereits geforscht',
      labUpgrading: 'Scholarium wird ausgebaut',
    });
    expect(NEEDS_LAB_BUSY).toBe('Das Scholarium forscht gerade');
  });
});
