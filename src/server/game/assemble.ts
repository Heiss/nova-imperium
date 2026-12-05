// The tables of dispatch.ts and state.ts (#326): the actions and the parts of
// the state of the frame plus those of every listed server feature. A name, a
// key or an order number defined twice stops the start with both files named,
// so no feature silently replaces another by the order of a spread.
import { claim } from '../claim.ts';
import type { Action } from './actions.ts';
import { switchOn } from '../../core/round.ts';
import type {
  FeatureSwitch,
  ServerJob,
  ServerStart,
  Gate,
  Handlers,
  ServerFeature,
  StatePart,
} from './feature.ts';

/** The modules as the generated list gives them: `[path in src/server, serverFeature]`. */
export type Listed = readonly (readonly [string, ServerFeature])[];

const FRAME_ACTIONS = 'src/server/game/dispatch.ts';
const FRAME_STATE = 'src/server/game/state.ts';

const fileOf = (name: string): string => `src/server/${name}.ts`;

/** All actions, the switches of those of a feature that can be off, and the names of the admin actions. */
export interface ActionTables {
  actions: Record<string, Action>;
  /** A Map: the name of an action comes from the browser (CodeQL on #395). */
  gates: ReadonlyMap<string, Gate>;
  admin: ReadonlySet<string>;
}

/** The switches of a feature as a list (#579). */
const switchesOf = (feature: ServerFeature): readonly FeatureSwitch[] =>
  feature.switch === undefined
    ? []
    : 'name' in feature.switch
      ? [feature.switch]
      : feature.switch;

/** The gate of a switch; a name that is no switch stops the start (#579). */
function gateOf(name: string, one: FeatureSwitch): Gate {
  const enabled = (round: Parameters<Gate['enabled']>[0]): boolean =>
    switchOn(round as unknown as Record<string, unknown>, one.name);
  try {
    enabled({} as Parameters<Gate['enabled']>[0]);
  } catch (error) {
    throw new Error(`${fileOf(name)}: ${(error as Error).message}`, {
      cause: error,
    });
  }
  return { enabled, off: one.off, name: one.name };
}

/** The gate of the action `type` of a feature: the switch that names it, or its only switch for all. */
function gateFor(
  type: string,
  gates: readonly (readonly [FeatureSwitch, Gate])[],
): Gate | undefined {
  return gates.find(
    ([one]) => one.actions === undefined || one.actions.includes(type as never),
  )?.[1];
}

/** The actions of the frame and of all `features`, each name once. */
export function assembleActions(
  frame: Handlers,
  features: Listed,
): ActionTables {
  const actions = { ...frame } as unknown as Record<string, Action>;
  const owners = new Map(
    Object.keys(frame).map((name) => [name, FRAME_ACTIONS]),
  );
  const gates = new Map<string, Gate>();
  const admin = new Set<string>();
  for (const [name, feature] of features) {
    const own = switchesOf(feature).map(
      (one) => [one, gateOf(name, one)] as const,
    );
    const groups = [
      [feature.actions, undefined],
      [feature.adminActions, admin],
    ] as const;
    for (const [table, group] of groups)
      for (const [type, action] of Object.entries(table ?? {})) {
        claim('action', owners, type, fileOf(name));
        // The table is by name: the input of each handler was checked against
        // the map of its name (feature.ts), here the type is erased.
        actions[type] = action as unknown as Action;
        group?.add(type);
        const gate = gateFor(type, own);
        if (gate) gates.set(type, gate);
      }
  }
  return { actions, gates, admin };
}

/** The parts of the frame and of all `features` by ascending order, each key and number once. */
export function assembleState(
  frame: readonly StatePart[],
  features: Listed,
): readonly StatePart[] {
  const parts: (readonly [string, StatePart])[] = [
    ...frame.map((part) => [FRAME_STATE, part] as const),
    ...features.flatMap(([name, feature]) =>
      // A feature that is switched off keeps its state; only its actions are
      // refused and its views hidden (owner, 2026-12-01, #579).
      feature.state ? [[fileOf(name), feature.state] as const] : [],
    ),
  ];
  const keys = new Map<string, string>();
  const orders = new Map<string, string>();
  for (const [file, part] of parts) {
    claim('state order', orders, String(part.order), file);
    for (const key of part.keys) claim('state key', keys, key, file);
  }
  return parts.map(([, part]) => part).sort((a, b) => a.order - b.order);
}

/** The actions whose switch refuses with `off`: those of the features behind one switch. */
export const gatedBy = (
  gates: ReadonlyMap<string, Gate>,
  off: string,
): ReadonlySet<string> =>
  new Set([...gates].filter(([, gate]) => gate.off === off).map(([t]) => t));

/**
 * The jobs of all `features` that run `every`, by ascending order. A name used
 * twice, or an order used twice among the jobs of one interval, stops the
 * start with both files named (#614).
 */
export function assembleJobs(
  features: Listed,
  every: ServerJob['every'],
): readonly ServerJob[] {
  const names = new Map<string, string>();
  const orders = new Map<string, string>();
  const jobs: ServerJob[] = [];
  for (const [name, feature] of features)
    for (const entry of feature.jobs ?? []) {
      claim('job name', names, entry.name, fileOf(name));
      claim('job order', orders, `${entry.every} ${entry.order}`, fileOf(name));
      if (entry.every === every) jobs.push(entry);
    }
  return jobs.toSorted((first, second) => first.order - second.order);
}

/** The parts of the start of all `features` by ascending order, each name and order once (#614). */
export function assembleStarts(features: Listed): readonly ServerStart[] {
  const names = new Map<string, string>();
  const orders = new Map<string, string>();
  const starts: ServerStart[] = [];
  for (const [name, feature] of features)
    for (const part of feature.starts ?? []) {
      claim('start name', names, part.name, fileOf(name));
      claim('start order', orders, String(part.order), fileOf(name));
      starts.push(part);
    }
  return starts.toSorted((first, second) => first.order - second.order);
}
