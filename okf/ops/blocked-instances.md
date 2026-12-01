---
type: Policy
title: 'Blocked instances of the error reports'
description: 'The anonymous marks of instances whose automatic error reports the loop ignores (#549).'
---

# Blocked instances of the error reports

* **[E]** The block list of instance marks lives here (#549, owner,
  2026-12-01). Every automatic error report names the anonymous mark of
  its instance („Instanz: `<mark>`“ in the issue and in every comment). No
  instance reads this file; the release loop does: an issue or comment of a
  mark below is not worked on, and the loop may close such an issue with a
  note that the instance is blocked.
* **[V]** A mark goes onto the list on the owner's word, with the date and
  the reason (spam, a broken or hostile instance); it comes off the same
  way.

| Mark | Since | Reason |
| ---- | ----- | ------ |
