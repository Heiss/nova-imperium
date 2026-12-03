---
type: log-entry
date: 2026-12-03T23:00
kind: Code
issues: [717]
---

#717 (owner, 2026-12-03): the symbol of a Trümmerfeld on the Sternenkarte is a button like the moon symbol (`debris-btn`, `data-act="gdebris"`, `aria-expanded`, a stable id `debris-<field id>`), and a tap or click opens a small popover with the text of `debrisTip` (no new text); a second tap on it, a tap on another symbol (which opens its own) or a tap outside closes it (`ui.gdebris` holds the open field, one listener of `features/galaxy.ts` handles the tap outside). Enter and Space toggle it as on any button; the hover tooltip stays on the picture, whose markup is the frozen `debrisMark`. The button is 44 px high and wide on a phone (the rule of 2026-11-20); there the popover sits over the tab bar like a note (`position: fixed`), so it is whole on the screen wherever the symbol is (the first version at the symbol ran 120 px over the right edge, found by the E2E). „Bergung“ is unchanged. The reference test of the Sternenkarte (`galaxy-reference.test.ts`) compares the closed button with the frozen picture inside; the popover is tested in `views/galaxy.test.ts`. `e2e/debris-tap.spec.ts` covers the phone (tap, second tap, tap outside, 44 px, whole on the screen, „Bergung“), the keyboard and the desktop click.
