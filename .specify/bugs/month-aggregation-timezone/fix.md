# Bug Fix: Month aggregation now uses the card's time zone

- **Slug**: month-aggregation-timezone
- **Fixed**: 2026-12-09
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Replaced the two native browser-local `Date` month branches in `src/card/timeline/timeline-slots.ts` with Luxon arithmetic evaluated in the card's `time_zone`, so month aggregation follows the card zone like the hour/day/week branches and the project's own day-zone contract (issue #79). Added two regression tests that fail on the pre-fix code under the suite's `TZ=UTC` gate.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `src/card/timeline/timeline-slots.ts` | modified | `buildTimelineSlots` month block → `DateTime.fromJSDate(rangeStart, zone).startOf("month")` + `plus({ months: 1 })` loop, mirroring the day branch; obsolete "keep native `Date`" comment removed |
| `src/card/timeline/timeline-slots.ts` | modified | `advanceSlotStartMs` month branch → `DateTime.fromMillis(prevStartMs, zone).plus({ months: 1 }).toMillis()` |
| `tests/unit/ha-api.test.ts` | added tests | Two month-zone regression tests beside the day-zone pin (:955); `advanceSlotStartMs` added to the timeline import |
| `src/card/picker-preview.ts` | none (checked) | Assessment's open question resolved by inspection: `slotMonth` (:130) already uses Luxon in the target zone; the demo timeline comes from `buildChartTimeline`, so the demo path benefits from the fix automatically |

## Diff Highlights

```diff
-  // Month slots: keep native `Date` calendar math to match legacy chart behavior
-  // (tests and card use `new Date(y, m, d)` local dates; mixing with Luxon+UTC shifts boundaries).
+  // Month slots follow the card's zone like every other branch (issue #79);
+  // native `Date` calendar math would use the browser's zone instead.
   {
-    const cursor = new Date(rangeStart.getTime());
-    cursor.setHours(0, 0, 0, 0);
-    cursor.setDate(1);
-    ...
-      cursor.setMonth(cursor.getMonth() + 1);
+    let cursor = DateTime.fromJSDate(rangeStart, zone).startOf("month");
+    while (cursor.toMillis() <= endDt.toMillis()) {
+      timeline.push(cursor.toMillis());
+      cursor = cursor.plus({ months: 1 });
     }
   }
```

```diff
 // advanceSlotStartMs, month branch
-  const d = new Date(prevStartMs);
-  d.setMonth(d.getMonth() + 1);
-  return d.getTime();
+  return DateTime.fromMillis(prevStartMs, zone).plus({ months: 1 }).toMillis();
```

## Tests Added or Updated

- `tests/unit/ha-api.test.ts` → "uses IANA time zone for month buckets, not implicit local drift (issue #79)" — `buildTimelineSlots(start, end, "month", "Europe/Warsaw")` must equal the Luxon-computed Warsaw-local month start (`2025-05-31T22:00Z` for the June-2025 window). Pre-fix, native Date math under `TZ=UTC` returned the UTC month start (`2025-06-01T00:00Z`) regardless of `timeZone` → fails before, passes after.
- `tests/unit/ha-api.test.ts` → "advances month buckets in the IANA time zone, not the browser zone (issue #79)" — for every Warsaw 2026 month start, `advanceSlotStartMs` must return the next Warsaw month start (independently constructed via `DateTime.fromObject`). Pre-fix native `setMonth` kept the browser-local day number (Feb 1 Warsaw = `Jan 31 23:00Z` rolled over to Mar 3 via Feb-31 overflow instead of Mar 1 = `Feb 28 23:00Z`) → fails before at the m=2 iteration, passes after.

## Local Verification

- `npm test` (`TZ=UTC vitest run`) → **936/936 passed** (77 files), including the 2 new tests; no existing test broke (zone `"UTC"` tests are behavior-identical, as the assessment predicted).
- `npm run typecheck` → clean.
- `npm run lint` → clean.
- **Fails-before-fix check**: `git stash push src/card/timeline/timeline-slots.ts` + `TZ=UTC npx vitest run tests/unit/ha-api.test.ts -t "issue #79"` → both new tests **fail** on the pre-fix code (advance test: expected `1772319600000` = Feb 28 23:00Z, received `1772578800000` = Mar 3 23:00Z); `git stash pop` → both pass again.
- **One-off non-UTC gate** (per assessment): `TZ=America/New_York npx vitest run` → 8 failed / 928 passed. All 8 failures are in `format-period-label` (1), `period-row-label` (6), `time-windows-presets-golden` (2) — verified **pre-existing** by re-running those files with the fix stashed (identical failures without the fix). They concern label formatting and frozen golden window boundaries, not timeline slots; the new tests pass under NY as well.

## Deviations from Assessment

None — the fix matches the preferred remediation exactly. The assessment's open question (whether to align `slotMonth` in `picker-preview.ts`) resolved by inspection: it is already zone-correct (Luxon in the target zone), so there was nothing to align and no scope expansion was needed.

## Follow-ups

- Changelog entry under 1.3.2: user-visible change — month ticks and the forecast denominator move to the correct months for users whose browser TZ ≠ card `time_zone` (release step, not done here).
- The 8 pre-existing TZ-dependent tests above fail under a non-UTC process TZ and suggest other browser-local `Date` math outside this bug's scope (notably legacy preset window boundaries in the golden tests, off by the full zone offset). Candidate for a separate assessment/issue — not a regression from this fix.
- Optional hardening: a CI lane or script variant that runs the suite under a non-UTC `TZ` to catch browser-local regressions earlier.
- Changes are uncommitted on `main` (`src/card/timeline/timeline-slots.ts`, `tests/unit/ha-api.test.ts`, plus this bug directory); commit when ready.
