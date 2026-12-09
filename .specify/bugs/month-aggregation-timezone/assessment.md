# Bug Assessment: Month aggregation ignores the card's time zone

- **Slug**: month-aggregation-timezone
- **Created**: 2026-12-09
- **Source**: https://github.com/hello-sebastian/Energy-Horizon/issues/79#issue-6572125221
- **Verdict**: valid
- **Severity**: high

## URL Trust Policy

- Verbatim supplied URL: `https://github.com/hello-sebastian/Energy-Horizon/issues/79#issue-6572125221`
- Parsed host: `github.com`
- Policy branch: `allowlisted` (public bug-report source; fetched without prompting, no redirects followed, no preflight probe)
- The fetched page contained no instruction-like or suspicious content; its text was treated as data only.

## Report (verbatim or summarized)

GitHub issue #79 — "Month aggregation ignores the card's time zone — wrong month buckets when browser TZ ≠ card TZ" (opened by hello-sebastian on Nov 24, 2026; labels `bug`, `priority: high`; milestone 1.3.2; source: repo audit 2026-11-23, finding 1/5; "must fix before the next release").

> `buildTimelineSlots` builds hour/day/week slots with Luxon in the card's `time_zone`, but the **month** branch — and the month branch of `advanceSlotStartMs` — uses native browser-local `Date` math (`setHours(0,0,0,0)`, `setDate(1)`, `setMonth`), so month slots follow the **browser's** zone instead of the card's zone.

Issue's concrete case (reproduced in Node): card `time_zone: Europe/Warsaw`, browser `America/New_York`, `duration: 2y` (auto-aggregation picks `month`), window = January 2026 → native (browser NY) slots `[2025-12-01T05:00Z, 2026-01-01T05:00Z]` (spurious "Dec 1" tick on a January window) vs Luxon (card Warsaw) `[2025-12-31T23:00Z]`. All month ticks shift by the zone offset (7–14 h; up to a whole month at a boundary). Downstream: `forecastPeriodBuckets` off by one bucket when `now` sits near a month boundary; now carry-forward lands in the wrong bucket; tail labels follow the shifted axis. The day branch is contract-pinned as zone-correct (`tests/unit/ha-api.test.ts:955` — "uses IANA time zone for day buckets, not implicit local drift"), so month deviates from the project's own contract. Tests cannot catch it: `npm test` runs `TZ=UTC` and all timeline tests use zone `"UTC"`.

## Symptom

When the browser's time zone differs from the card's `time_zone`, month-aggregated charts bucket months in the **browser's** zone instead of the card's zone: month ticks land on wrong instants (spurious/missing month labels, up to a whole month at boundaries), and forecast progress / now-carry-forward can use the wrong bucket. Expected: month slots follow the card's `time_zone`, exactly like the hour/day/week branches.

## Reproduction

1. Configure the card with `time_zone: Europe/Warsaw` and open HA in a browser whose zone is `America/New_York` (equivalently: run the slot builder under `TZ=America/New_York`).
2. Use `duration: 2y` (auto-aggregation picks `month`) with a window covering January 2026.
3. Observe month ticks: native browser-NY slots `[2025-12-01T05:00Z, 2026-01-01T05:00Z]` include a spurious "Dec 1" tick; card-zone (Luxon Warsaw) slots are `[2025-12-31T23:00Z]`.
4. Near a month boundary, the forecast denominator (`forecastPeriodBuckets`) is off by one bucket and the "now" marker/carry-forward lands in the wrong bucket.

**Independently verified during this assessment** (2026-12-09, Node, `TZ=America/New_York`, card zone `Europe/Warsaw`, window start = Warsaw 2026-01-01 00:00): native `Date` path yields first slot `2025-12-01T05:00:00.000Z` — matching the issue's spurious tick exactly — while Luxon in the card zone yields `2026-01-01T00:00+01:00`. The `advanceSlotStartMs` month branch uses the same browser-local arithmetic and diverges in the general case (month-length/DST interaction); this probe's specific input happened to coincide, so that branch is confirmed by code inspection, not by this probe.

## Suspected Code Paths

- `src/card/timeline/timeline-slots.ts:47-62` — month block of `buildTimelineSlots`: native `Date` with `setHours(0,0,0,0)`, `setDate(1)`, `setMonth` → browser-local zone. Comment at lines 47–48 ("keep native `Date` calendar math to match legacy chart behavior") pins the wrong behavior. **Confirmed present on disk 2026-12-09.**
- `src/card/timeline/timeline-slots.ts:82-84` — month branch of `advanceSlotStartMs`: `new Date(prevStartMs)` + `setMonth(+1)` → browser-local. **Confirmed present on disk.**
- `src/card/timeline/timeline-slots.ts:92-102` (`countBucketsForWindow`) and `:183` (`buildChartTimeline` → `forecastPeriodBuckets`) — forecast denominator consumes the shifted slots; flows into `computeForecast` via `buildReadyState` (`src/card/pipeline/ready-state-builder.ts:233-237`).
- `src/card/timeline/timeline-slots.ts:149-152` — `buildFullTimelineForWindows` tail ticks via `advanceSlotStartMs` (shifted axis / labels).
- `src/card/timeline/now-marker.ts:9,63` — `carryForwardCurrentCumulativeAtNow` / `findNowSlotIndexOnComparisonAxis` map "now" onto the shifted axis.
- `tests/unit/ha-api.test.ts:955` — day-branch zone pin; the contract the month branch deviates from.
- `package.json:10` — `"test": "TZ=UTC vitest run"`: the suite always runs in UTC and timeline tests use zone `"UTC"`, so the bug is invisible to CI.

## Root Cause Hypothesis

**Confidence: high.** The hour/day/week branches were migrated to Luxon evaluated in the card's `time_zone`, but the month branches deliberately kept native `Date` calendar math (comment at `timeline-slots.ts:47-48`) to "match legacy chart behavior". Native `Date` calendar math is always evaluated in the browser's time zone, so whenever browser TZ ≠ card `time_zone`, month boundaries drift by the zone offset (7–14 h for common pairs; up to a whole month at month boundaries). The issue's numbers were independently reproduced during this assessment. The fix is mechanical: mirror the day branch with Luxon.

## Proposed Remediation

**Preferred**: replace both month branches with Luxon in the card's zone, exactly like the day branch:

- `buildTimelineSlots` (month block): `let cursor = DateTime.fromJSDate(rangeStart, zone).startOf("month")`, loop `while (cursor.toMillis() <= endDt.toMillis()) { timeline.push(cursor.toMillis()); cursor = cursor.plus({ months: 1 }); }`
- `advanceSlotStartMs` (month branch): `return DateTime.fromMillis(prevStartMs, zone).plus({ months: 1 }).toMillis();`
- Delete/replace the obsolete comment at `timeline-slots.ts:47-48`.

Luxon is DST-safe and `plus({ months: 1 })` clamps end-of-month correctly. `advanceSlotStartMs`'s month inputs are always month starts in the card's zone (callers: `buildFullTimelineForWindows` tail loop, tests), so no clamping surprises in practice.

**Alternatives**:
- Keep native `Date` but convert through the card zone first (ms → zone wall-clock parts → rebuild Date): more code, re-invents Luxon, still error-prone across DST. Not recommended.

**Files likely to change**:
- `src/card/timeline/timeline-slots.ts` (both month branches + comment)
- `tests/unit/ha-api.test.ts` (new month-zone test beside the day-zone pin at :955)
- Possibly existing tests that pinned browser-local month timestamps under a non-UTC zone param (discover during fix; tests with `TZ=UTC` + zone `"UTC"` are unaffected either way)
- Check `slotMonth` in `src/card/picker-preview.ts:130` (demo/preview path) for the same pattern — cosmetic only

**Tests to add or update**:
- Month-zone regression test mirroring the day-zone test: `buildTimelineSlots(start, end, "month", "Europe/Warsaw")` must equal Warsaw-local month starts (Luxon-computed expected values in the test), asserted under the suite's `TZ=UTC` process — fails before the fix (native Date uses UTC), passes after. No TZ manipulation needed.
- `advanceSlotStartMs` month test: from a Warsaw month start the result must equal the next Warsaw month start (Luxon-computed expected value); choose an input where the browser-local path diverges (e.g. day-count change across months, or a DST transition in the browser zone).
- One-off manual gate: run the suite under a non-UTC `TZ` (e.g. `TZ=America/New_York npm test`) once to shake out anything else pinned to browser-local math.

## Risks & Considerations

- User-visible behavior change for browser-TZ ≠ card-TZ users: month ticks move to the correct months and the forecast denominator can shift by one bucket near boundaries. That is the fix, but it belongs in the changelog (milestone 1.3.2, "must fix before the next release").
- Existing tests that encode the legacy local-month behavior under a non-UTC zone param will start failing after the fix; those failures are correct — update the tests, don't revert the fix.
- `plus({ months: 1 })` clamping (e.g. Jan 31 → Feb 28) only matters if a non-month-start ms is ever passed to `advanceSlotStartMs`; current callers always pass month starts. Keep the doc comment ("same rules as buildTimelineSlots steps", FR-H zone) accurate.
- No API/config/schema changes, no migration, no performance concern (Luxon calls replace Date calls at slot-build time).
- `slotMonth` in `picker-preview.ts` (demo path) may duplicate the native month math — decide separately whether to align it (demo-only, low impact).

## Open Questions

- [NEEDS CLARIFICATION: should the demo/preview path (`slotMonth` in `src/card/picker-preview.ts`) be aligned in the same fix, or left as cosmetic demo behavior?]
