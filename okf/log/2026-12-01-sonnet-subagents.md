---
type: log-entry
date: 2026-12-01T23:20
kind: Decision
issues: [613, 612]
---

The owner decided that every building subagent of the release loop runs on Sonnet with high effort, always, while the main agent on Opus plans, supervises and keeps the quality; Sonnet's tokens are cheaper. Every pull request names the model, the effort and whether its issue belongs to the pilot „map the fog“ (#613), so that the metrics (#612) can tell the two experiments apart; if red runs, review findings or rework per pull request rise, the owner turns it back ([Briefs for subagents](/ops/subagent-briefs.md)).
