// The difference of two states of the same players, before and after an
// upgrade (#653, layer 2), and the list of the differences the upgrade may
// have. The engine takes the list as input: where it is written is another
// decision.
export type Json =
  null | boolean | number | string | Json[] | { [field: string]: Json };

type Kind = 'added' | 'removed' | 'changed';

export interface Difference {
  /** `player.planets[0].due`: keys with a dot or a bracket are written `["a.b"]`. */
  path: string;
  kind: Kind;
  before?: Json;
  after?: Json;
}

/** A difference the upgrade may have; `*` stands for one key, `[*]` for any index. */
export interface Allowed {
  path: string;
  kind: Kind;
  reason: string;
}

export interface Verdict {
  /** Differences no entry allows. */
  uncovered: Difference[];
  /** Entries that match no difference: the list may only name what happens. */
  unused: Allowed[];
}

const PLAIN_KEY = /^[^.[\]]+$/;

const keyPath = (parent: string, name: string): string => {
  if (!PLAIN_KEY.test(name)) return `${parent}[${JSON.stringify(name)}]`;
  return parent === '' ? name : `${parent}.${name}`;
};

const isObject = (
  value: Json | undefined,
): value is { [field: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function walkList(
  before: Json[],
  after: Json[],
  path: string,
  found: Difference[],
): void {
  const length = Math.max(before.length, after.length);
  for (let index = 0; index < length; index++)
    walk(before[index], after[index], `${path}[${index}]`, found);
}

function walkObject(
  before: { [field: string]: Json },
  after: { [field: string]: Json },
  path: string,
  found: Difference[],
): void {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const name of [...names].sort())
    walk(before[name], after[name], keyPath(path, name), found);
}

/** A value on one side only is added or removed; two lists or objects go on, anything else is compared whole. */
function walk(
  before: Json | undefined,
  after: Json | undefined,
  path: string,
  found: Difference[],
): void {
  if (before === undefined && after !== undefined)
    found.push({ path, kind: 'added', after });
  else if (after === undefined && before !== undefined)
    found.push({ path, kind: 'removed', before });
  else if (Array.isArray(before) && Array.isArray(after))
    walkList(before, after, path, found);
  else if (isObject(before) && isObject(after))
    walkObject(before, after, path, found);
  else if (JSON.stringify(before) !== JSON.stringify(after))
    found.push({ path, kind: 'changed', before, after });
}

/** Every leaf that differs between two states, by path. */
export function stateDifferences(before: Json, after: Json): Difference[] {
  const found: Difference[] = [];
  walk(before, after, '', found);
  return found;
}

const escape = (text: string): string =>
  text.replace(/[$()+.?\\^{|}]/g, '\\$&').replace(/\[/g, '\\[');

/** The regular expression of a path with `*` and `[*]`. */
export function pathPattern(path: string): RegExp {
  const source = path
    .split('[*]')
    .map((part) =>
      part
        .split('*')
        .map((piece) => escape(piece))
        .join('[^.[\\]]+'),
    )
    .join('\\[\\d+\\]');
  return new RegExp(`^${source}$`);
}

const covers = (entry: Allowed, found: Difference): boolean =>
  entry.kind === found.kind && pathPattern(entry.path).test(found.path);

/** Which differences no entry allows, and which entries match no difference. */
export function judge(
  differences: readonly Difference[],
  allowed: readonly Allowed[],
): Verdict {
  return {
    uncovered: differences.filter(
      (found) => !allowed.some((entry) => covers(entry, found)),
    ),
    unused: allowed.filter(
      (entry) => !differences.some((found) => covers(entry, found)),
    ),
  };
}
