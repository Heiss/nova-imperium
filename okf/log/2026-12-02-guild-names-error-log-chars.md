---
type: log-entry
date: 2026-12-02T02:00
kind: Fix
issues: [618, 626]
---

Follow-up of #618, built as #626: a guild name is refused as taken when it has the same key (NFKC, case folding) as the name of another guild, also when a guild is renamed („éclat blanc“ and „ÉCLAT BLANC“, a name in full-width letters, „Straße“ and „STRASSE“, a ligature); tags need nothing, they are ASCII by their rule. `nova names` lists guild names too. The error log drops the characters a text never keeps with the definition of `clean()` (`UNSEEN` in `context.ts`), before it scrubs: a zero-width character inside `password=` or a token had kept the scrubber from recognising it. Confusable letters of another script stay a proposal for the owner: refuse names that mix Latin with Cyrillic or Greek, and a small table of look-alikes in the key.
