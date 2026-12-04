// The bounds of the IDs the actions take (#581, owner rule: every limit is one
// constant in src/core): the ID of an account and the ID of a case of the
// account watch.

/** The longest ID of an account an action reads. */
export const MAX_USER_ID = 40;

/** The smallest ID of a case of the account watch. */
export const FIRST_CASE_ID = 0;
