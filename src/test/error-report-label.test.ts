// The workflow that labels the automatic error reports (#549; owner,
// 2026-12-01): it recognises the body the server writes and sets the label
// of the server, which the instances no longer set themselves.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { issueBody, REPORT_LABEL } from '../server/error-report/text.ts';

const workflow = readFileSync(
  '.github/workflows/error-report-label.yml',
  'utf8',
);

describe('the label of the automatic error reports (#549)', () => {
  it('matches the beginning of every body the server writes', () => {
    const marker = /startsWith\(github\.event\.issue\.body, '([^']+)'\)/.exec(
      workflow,
    )![1]!;
    for (const kind of ['server', 'client'] as const) {
      const body = issueBody({
        kind,
        fingerprint: '0123456789abcdef',
        instance: 'mark',
        name: 'TypeError',
        place: 'x',
        message: 'm',
        stack: 's',
        first: 0,
        last: 1,
        versions: [['26.12.1', 1]],
        browsers: [],
      } as never);
      expect(body.startsWith(marker)).toBe(true);
      expect(body).toContain('Fingerabdruck: `0123456789abcdef`');
    }
  });

  it('sets the label of the reports, with nothing but issues: write', () => {
    expect(workflow).toContain(`-f 'labels[]=${REPORT_LABEL}'`);
    expect(workflow).toContain('permissions: {}');
    expect(workflow).toMatch(/permissions:\n\s+issues: write/);
    expect(workflow).not.toContain('actions/checkout');
  });
});
