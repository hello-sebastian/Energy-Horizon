# Bug Verification: Month aggregation ignores the card's time zone

- **Slug**: month-aggregation-timezone
- **Tested**: 2026-12-09
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The bug is verifiably dead: an automated reproduction of the assessment's exact scenario — real `buildTimelineSlots`/`buildChartTimeline`/`advanceSlotStartMs` with the browser zone (process TZ) set to `America/New_York` and the card zone `Europe/Warsaw`, January 2026 window, month aggregation — fails on the pre-fix code with the issue's verbatim numbers (spurious `[2025-12-01T05:00Z, 2026-01-01T05:00Z]` ticks, 2-bucket forecast denominator) and passes on the fixed code with the correct Warsaw slot `[2025-12-31T23:00Z]`. No regressions: 936/936 suite green, typecheck and lint clean, and the two committed regression tests fail pre-fix / pass post-fix.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Reproduction (post-fix) | Temporary test `tests/unit/verify-month-aggregation-timezone.test.ts` (deleted after run): real timeline functions, `TZ=America/New_York` process (simulated browser), card zone `Europe/Warsaw`, Warsaw January 2026 window, `aggregation: "month"` — the assessment's reproduction steps run through the real code. 3 scenarios: month slots, forecast denominator via `buildChartTimeline`, `advanceSlotStartMs` month step | pass | Pre-fix (via `git stash` of `src/card/timeline/timeline-slots.ts`): **3/3 failed** with the issue's exact values — slots `[1764565200000, 1767243600000]` = `[2025-12-01T05:00Z, 2026-01-01T05:00Z]` (spurious Dec-1 tick) vs expected `[1767222000000]` = `[2025-12-31T23:00Z]`; the 2-element slot array also demonstrates the off-by-one `forecastPeriodBuckets` (2 vs 1); advance returned `2026-03-28T22:00Z` instead of `2026-03-31T22:00Z` (Apr 1 Warsaw). Post-fix: 3/3 pass. Repo restored afterwards (`git status` clean of the temp file) |
| New / updated tests | `TZ=UTC npx vitest run tests/unit/ha-api.test.ts -t "issue #79"` | pass | The 2 committed regression tests; fails-before-fix was verified during the fix phase (same stash method) |
| Regression suite | `npm test` (`TZ=UTC vitest run`) | pass | **936/936 (77 files)** — includes the 2 new regression tests; no existing test broke |
| Lint / type-check | `npm run typecheck` · `npm run lint` | pass | both clean |

## Output Excerpts

Pre-fix reproduction run (fix stashed, `TZ=America/New_York`):

```
× month slots are the card-zone month start — no spurious browser-zone tick
  → expected [ 1764565200000, 1767243600000 ] to deeply equal [ 1767222000000 ]
× forecast denominator counts one Warsaw month bucket
  → expected [ 1764565200000, 1767243600000 ] to deeply equal [ 1767222000000 ]
× advanceSlotStartMs steps Warsaw months in the card zone
  → expected 1774735200000 to be 1774994400000 // Object.is equality
Test Files  1 failed (1)   Tests  3 failed (3)
```

(`1764565200000` = `2025-12-01T05:00Z`, `1767243600000` = `2026-01-01T05:00Z`, `1767222000000` = `2025-12-31T23:00Z` — matching issue #79's native-vs-Luxon slots verbatim.)

Post-fix (same run, fix applied): `✓ tests/unit/verify-month-aggregation-timezone.test.ts (3 tests)`; full suite: `Tests 936 passed (936)`; `tsc --noEmit` and `eslint` clean.

## Residual Risks

- **No live-HA visual pass**: the verification exercised the assessment's reproduction through the real pure functions under the issue's exact zone conditions; the bug is pure date math with no DOM/renderer dependency, so the remaining gap is only cosmetic confirmation. Optional: open a card with `time_zone` ≠ browser TZ and `duration: 2y` → month ticks should land on the correct calendar months.
- The suite still has 8 **pre-existing** TZ-dependent failures under a non-UTC process TZ (label formatting + frozen golden window boundaries — documented in fix.md, identical with the fix stashed). Unrelated to this fix; the TZ=NY verification run was scoped to the reproduction file because of it.
- Downstream consumers (`carryForwardCurrentCumulativeAtNow`, `findNowSlotIndexOnComparisonAxis`, tail labels) were not re-verified individually — they consume the now-correct axis and their tests are green in the full suite.
- Changes are uncommitted on `main` (`src/card/timeline/timeline-slots.ts`, `tests/unit/ha-api.test.ts`, plus this bug directory).

## Recommendation

Close — the bug's mechanism is dead: the pre-fix code reproduces issue #79's exact wrong slots and off-by-one denominator, the fixed code produces the card-zone-correct values, and the full gate is green. Recommend closing public issue #79 once the fix is committed and released (milestone 1.3.2, with the changelog entry noted in fix.md). No re-assessment needed.
