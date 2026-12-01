// The kinds of a report (#117): one list for the type of the state, the
// repository and the CHECK of `reports.type` in the database, which
// src/server/db/report-types-check.test.ts compares with it (#582).

/** The kinds of a report. */
export const REPORT_TYPES = ['info', 'spy', 'battle', 'survey'] as const;

export type ReportType = (typeof REPORT_TYPES)[number];
