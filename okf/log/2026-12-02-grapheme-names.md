---
type: log-entry
date: 2026-12-02T12:00
kind: Decision and code
issues: [581]
---

#581 (owner, option 2): the length of a player name and a planet name is counted in grapheme clusters by `graphemeCount` (`src/core/graphemes.ts`), on the server and in the browser, after `clean()` in both. 11 emoji are 11 characters, 21 are refused; combining marks and joined emoji count once. The core check replaces `maxlength` on the name fields (registration, rename, lookups by name). `clean()` keeps the joiner U+200D between two pictographs so a joined emoji is not split; elsewhere it is still removed (that exception is [V]). The other text limits stay as they are ([Limits](/architecture/limits.md)).
