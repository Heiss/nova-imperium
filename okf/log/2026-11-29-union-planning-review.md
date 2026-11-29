---
type: log-entry
date: 2026-11-29T14:05
kind: Decision
issues: [466]
---

Review of [two-phase attack union planning](/log/2026-11-29-union-planning.md), requested by the owner, builds on #466. The owner also asked to retain what went wrong in the estimate and the implementation handoff.

- **[V] Estimation.** The original estimate of three to five working days for this change was materially too high and too precise. The fleet form, server-side flight and combat rules, invitation flow and round switch were visible before the estimate and reduced implementation work. Inspect the actual entry points and existing tests before giving a range. Name what can be reused and what must change. Estimate the first working change separately from review, regression tests and CI turnaround. Revise the estimate once the first assumption changes.
- **[V] Status reporting.** The first browser exercise established that the local happy path worked. It was premature to describe the change as finished. Report a working local implementation, a reviewed/tested change, a green CI Gate and a merge as distinct observed states. A broad green unit run does not substitute for a browser test of an interaction, and local coverage does not establish the remote gate for the exact head.
- **[V] Usability evidence.** Desktop passed while the phone could not tap „Bearbeiten“ reliably inside an overflowing table. Replace the contribution table with a list that wraps and keeps the controls visible. Exercise the task on both widths from the player's perspective: open the invitation, get focus on the correct plan, add from two origins, edit, and withdraw. Keep the failing phone case as a repository regression test. Exercise the timing switch through the actual admin panel.
- **[V] Event order and persistence.** After downtime, process planning expiry and deferred starts alongside fleet events in time order. Returning ships at expiry before an older fight would change who defends. Test catch-up over both events, not just each isolated timer. Verify that loss of an origin cancels the execution and releases unlaunched ships without refunding fuel already spent.
- **[V] Gate checks.** Run the cheap repository checks early. The first changelog exceeded the 300-character limit and the planning source exposed an unused type. For mutation testing, more than a thousand mutants and many static mutants on one changed-file part put the local estimate in hours despite a fast normal test run. Keep this time separate from implementation estimates. These observations do not change coverage floors, the CI Gate, or the squash-merge rule.
