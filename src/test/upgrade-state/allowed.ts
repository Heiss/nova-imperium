import type { Allowed } from './diff.ts';

/**
 * The differences the upgrade from the last release may have. Empty until the
 * owner decides where the list is written and by whom (#653, Q35).
 */
export const ALLOWED: readonly Allowed[] = [];
