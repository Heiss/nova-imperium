---
type: log-entry
date: 2026-12-04T19:30
kind: Code
issues: [747, 118]
---

#747, part 1 of 3 (owner, 2026-12-04): the research „Auspex-Sondierung“ (`sonar`) and the ship „Auspex-Sondenschiff“ (`sonarship`) are catalog entries with the confirmed values: research Forschungslabor 5, Auspex-Lehre 6, Auspex-Kartographie 2, Impulsantrieb 5, 4,000 / 8,000 / 4,000; ship 10,000 / 20,000 / 10,000, Schiffswerft 8, speed 250 with Impulsantrieb, no rapid fire against it. `src/core/sonar.ts` holds the rules of the run time: T = 25 + 25 · level hours, 50 probes and 100,000 Promethium both used up at T, range as the Phalanx. Nothing places or runs the ship yet (parts 2 and 3). [V] Names, abbreviations, texts and the pictures (copies of the Auspex-Kartographie and the Spähschädel until drawn) are the builder's; the Todesstern has no rapid fire against the ship [V]; the generated cases of the missions and needs references keep the entries before #747, as for the Bergungsbarke. A missing space between „Springen“ and „Wieder bereit in“ in the Warp-Tor box of the fleet view, which the reference of #118 caught once the sample moved, is restored.
