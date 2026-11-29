---
type: log-entry
date: 2026-11-29T13:20
kind: Code
issues: [225, 466, 478, 502]
---

This revises the attack union rules of #225, #466, #478 and #502.

## Owner decisions

- [E] On Flotte, select the target and the standalone Auftrag „Verbandsangriff“. Only a successful „Absenden“ creates a draft and opens its block under „Flotten unterwegs“. „Verband starten“ ends planning and starts execution.
- [E] The leader invites from the fleet block, by typed name or by allowed friends and guild suggestions. The invitation report links to that plan. Each participant can add several contributions from planets or moons in the same block. Select the origin, review local availability, enter counts and save. Existing contributions remain visible. Each can be edited until launch or withdrawn individually. The founder can edit their lead contribution or dissolve the plan.
- [E] Saving reserves the selected ships immediately. They are unavailable to other actions and do not defend while reserved. Show the warning in the contribution form. Debit the fuel immediately at the origin. Refund it on dissolution or expiry before execution. At execution it is spent. Explain this behind „?“ at the fuel cost. Updating or withdrawing a contribution releases the superseded reservation and refunds its fuel before a replacement is charged.
- [E] Planning expires 24 hours after creation, including after edits. Release reservations and refund fuel.
- [E] The live timing setting controls the planned arrival field, its validation and the „Anpassen“ action. A leader sees the longest flight. At enabled timing, an unreachable time blocks launch, and „Anpassen“ takes the earliest reachable minute. At disabled timing, schedule the arrival from the longest flight when the leader starts. A faster contribution can depart later to arrive with the others.
- [V] Contributions use full speed and staggered departures, without cargo. This gives a fixed fuel charge at commitment. Reserve one fleet slot per contribution. In execution, no further contribution can be added or edited. A returning or recalled fleet follows the existing fleet rules. In-flight unions and stored delayed starts from the older flow continue to resolve.

## Confirmed design drafts

- [Fleet page, direct Auftrag and timing on/off](https://chatgpt.com/library?file_id=libfile_25328073f1448191a3e31ba176f2bf1f&account_id=personal). The owner subsequently confirmed that the panel opens after submitting.
- [Invited player, from invitation to execution](https://chatgpt.com/library?file_id=libfile_fb3e7eba2d808191b25a937a11d33d63&account_id=personal). The contribution editor was subsequently moved directly into the planning block.
- [Final inline editor and separate contribution rows](https://chatgpt.com/library?file_id=libfile_465ebf36060881918889a3c2d4ebab0a&account_id=personal).
