---
type: log-entry
date: 2026-12-01T01:00
kind: Decision
issues: [545, 285]
---

The owner on the texts of the Lexicanum (2026-11-30, #545): they read stiff and formal and sometimes not close to the code. Every article gets one structure („Was ist das?“, „So funktioniert es“, „Zusammenspiel“, „Zahlen“, „Tipps“ only where it helps), plain language with „du“ and short sentences, the mechanic as the code does it and how the systems connect. The loop rewrites all texts by area in several pull requests, and a merged pull request confirms its texts. From then on a pull request that changes a mechanic rewrites its article and every article that names it; a CI check reports a missing change, an exception needs the label `lexicon-unchanged`. The rule of #285 that keeps the articles up to date stays and is widened ([Lexicanum](/features/lexicanum.md), [Release loop](/ops/loop.md), `.claude/loop.md`).
