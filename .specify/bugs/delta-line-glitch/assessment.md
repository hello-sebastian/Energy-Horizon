# Bug Assessment: Delta line draws to the panel reference instead of the reference dot on the today line

- **Slug**: delta-line-glitch (user-provided)
- **Created**: 2026-12-12
- **Source**: https://github.com/hello-sebastian/Energy-Horizon/issues/87 (host `github.com`, policy branch: **allowlisted**)
- **Verdict**: valid — mechanism confirmed numerically; the defect is a spec-level contract collision (FR-902-AC), not a coding slip
- **Severity**: medium

## Report (verbatim or summarized)

Issue #87 "Delta line glitches" (labels `bug`, `priority: medium`, milestone 1.3.2):

> Sometimes delta line (between current point of current series and reference point) glitches and
> miss the reference point. Delta line in this example is drawn in wrong direction (reference point
> is above current pint but line is drawn to the bottom) and has wrong length – in this example even
> if it was drawn to the top it would miss the reference point.

Attachments fetched and stored next to this file: `Card.Config.md` (card config + resolved time
windows + LTS queries + full API responses), `screenshot-1.png` (zoomed today line),
`screenshot-2.png` (full card). Config: `year_over_year`, `aggregation: week`, custom windows
current `2025-12-31T23:00Z → 2026-12-12T15:44:24Z`, reference `2024-12-31T23:00Z →
2025-12-31T22:59:59.999Z`, `show_forecast: true`, `debug: true`.

Panels in the screenshot: 2026 TO THIS DAY `162,14 kWh`, 2025 TO THIS DAY `137,78 kWh`, delta
`+24,35 kWh | +17,7 %`, TOTAL `179,61 kWh`. Screenshot geometry: on the bold today tick the grey
reference dot sits **above** the teal current dot, and the red delta segment hangs **below** the
current dot into empty space.

## Symptom

The vertical delta segment at the today slot is drawn between the current series value at the today
slot and `panelReferenceCumulative` (the "TO THIS DAY" reference number), while the reference dot
drawn on the same today line sits at the reference **series value at the today slot**. When the
current series' last real point is not in the today slot (here: a 9-week LTS data hole plus a
counter reset in the remaining bucket), these two reference values differ, so the segment points
away from the dot the user reads as "the reference point" and has a length that matches neither.

## Reproduction

Numeric repro (real pipeline + replayed renderer math — epsilon guard approximated, see the file
header, issue's own payload) —
`repro-delta-line.test.ts` in this directory, opt-in via `describe.runIf(EH_REPRO_87 === "1")`
so the default `npm test` gate stays untouched. Gate baseline evidence: `gate-baseline.txt` (raw
vitest summary, captured 2026-12-12 on HEAD `0f43988` + this untracked bug dir) — a default run
collects the repro as 1 skipped test: `Test Files 78 passed | 1 skipped (79)`,
`Tests 956 passed | 1 skipped (957)`. Run the repro with:
`EH_REPRO_87=1 TZ=UTC npx vitest run .specify/bugs/delta-line-glitch/repro-delta-line.test.ts`:

1. Feed the two `statistics_during_period` responses from `Card.Config.md` through
   `mapLtsResponseToCumulativeSeries` → `assembleComparisonSeries` → `buildChartTimeline` →
   `computeSummary`, then replay `findNowSlotIndexOnComparisonAxis` + `alignSeriesOnTimeline` +
   `carryForwardCurrentCumulativeAtNow` + the delta-segment code from `echarts-renderer.ts`.
2. Observed (matches the screenshot and the panels exactly):
   - `todaySlotIndex = 49`; current series has **41 points, last at 2026-10-04T22:00Z** — the LTS
     feed jumps from that bucket straight to the reset bucket at 2026-12-06T23:00Z (9-week hole);
     the reset bucket (`change: -234078`) is skipped by `normalizePoints`.
   - current dot (today slot, carry-forward per FR-G): **162.135** → panel "162,14" ✓
   - reference dot at today slot (reference point 2025-12-14T23:00Z): **175.326**
   - `panelReferenceCumulative` (= `summary.reference_cumulative`, reference aligned to the last
     current point, i.e. Oct 2025): **137.784** → panel "137,78" ✓ (difference 24.351 / 17.67 % ✓)
   - Note on the reference feed: it also carries its own artifacts — a skipped meter reset in the
     2025-07-27T22:00Z week (`change: -424567`) and a missing week bucket. Both reference numbers
     above already exclude that week and are internally consistent, so it is not part of the
     glitch — but a verifier reconciling 175.326/137.784 by naively summing reference `change`
     values will get a mismatch.
   - drawn delta segment: `[137.784, 162.135]` at x = today slot — downward from the current dot,
     top end ≈13.19 below the reference dot: wrong direction and wrong length, as reported.
3. Condition for the glitch: the panel's reference value and the dot's reference value diverge.
   They are computed by two *different* alignment rules: the panel uses a ≤-match (last reference
   row with `timestamp + alignOffsetMs ≤ lastCurrentTs`,
   `timeline/reference-alignment.ts:29-37`), the dot uses a containment-match (reference row with
   `timestamp ∈ [slotStart, slotEnd)`, `echarts-renderer.ts:497-503`). Divergence happens (a) when
   the current series ends before the today slot — stale data: LTS hole / HA downtime, meter
   reset inside the bucket (skipped), LTS not yet having the partial bucket — or (b) when the
   LTS row grid is skewed against the chart slot grid, even with fresh data: for YoY + week the
   offset is 365 days = 52 weeks + 1 day, so the reference grid sits one weekday off and the
   ≤-match can land one reference row earlier than the containment-match. Counterfactual for this
   payload: a fresh current point in slot 49 (Monday row 2026-12-14 00:00 local =
   2026-12-13T23:00Z) would align the panel to the 2025-12-07 row (172.636) while the dot stays
   at the 2025-12-14 row (175.326) — Δ 2.69 kWh, the same "segment misses the dot" symptom at
   smaller magnitude. The stale case in #87 is the same divergence at 10-week scale. In configs
   where the current series ends in the today slot AND the grids align (e.g. day aggregation on
   a same-weekday anchor), the two values coincide and nothing looks wrong — hence "sometimes".
4. Capture-time inference: the issue's window ends 2026-12-12T15:44Z, but the screenshot's bold
   today tick reads "10 Dec", so the repro pins `NOW = 2026-12-10T12:00Z`. The inference does not
   affect any reproduced number: `todaySlotIndex = 49` for any `now` inside the weekly bucket
   2026-12-09T23:00Z → 2026-12-16T23:00Z, and the slot-aligned reference match is independent of
   `now` within that bucket.

## Suspected Code Paths

- `src/card/echarts-renderer.ts:1222-1269` — delta segment: `deltaReferenceY =
  panelReferenceCumulative ?? todayReferenceY` (L1230-1234), segment `[todaySlotIndex, yLo] →
  [todaySlotIndex, yHi]` (L1259-1268). The y endpoint is a value anchored at the *last current
  point's* x-position, drawn at the *today slot's* x-position.
- `src/card/echarts-renderer.ts:1301-1319` — reference dot at `[todaySlotIndex, todayReferenceY]`,
  i.e. on the reference line. The comment at L1225-1229 states this split is deliberate
  ("The reference dot (markPoint) stays on the line at `todayReferenceY`").
- `src/card/echarts-renderer.ts:1630-1662` — `alignSeriesOnTimeline` for both series (window-start
  alignment) + `carryForwardCurrentCumulativeAtNow` (FR-G) filling the today slot with the last
  known current value.
- `src/card/ha-api.ts:107-114` — `normalizePoints` skips buckets with negative `change`
  (meter reset) → the reset week contributes nothing to the current series.
- `src/card/ha-api.ts:190-224` — `computeSummary`: `reference_cumulative =
  referenceCumulativeAtAlignedCurrentEnd(...)` — reference cumulative aligned to the **last
  current point**, not to the today slot.
- `src/card/timeline/reference-alignment.ts:7-43` — the alignment search (`refPoint.timestamp +
  alignOffsetMs <= lastCurrentTs`).
- `src/card/pipeline/ready-state-builder.ts:221-232` — `alignOffsetMs = alignStartsMs[0] −
  alignStartsMs[1]`, then `computeSummary`; `renderer-config.ts:228` passes
  `state.summary.reference_cumulative` as `panelReferenceCumulative`.
- `specs/902-chart-rendering-interaction/spec.md:311` (FR-902-AC) and
  `specs/903-card-ui-composition/spec.md:52` — the segment-vs-dot split is not accidental: both
  specs mandate the delta segment's reference endpoint to be `panelReferenceCumulative` ("the
  panel value is the single source of truth; the chart surfaces MUST NOT derive a different value
  from the raw reference series at that slot"). The contract was set by the owner on 2026-11-02
  ("Option A+", see `.specify/bugs/tooltip-reference-mismatch/assessment.md` Decision Log) and is
  documented in `src/card/types.ts:470-477`.
- `tests/unit/echarts-renderer.test.ts:890-930` — pins the current split: segment
  `[[3, 25], [3, 30]]` while the reference dot is at `[3, 35]`.

## Root Cause Hypothesis

**High confidence — the mechanism is confirmed numerically; the defect sits at spec level.**

Mechanism: the delta segment mixes two different reference quantities — its x-coordinate is the
today slot, but its y endpoint is `panelReferenceCumulative`, the reference cumulative aligned to
the last *real* current point, while the reference dot is drawn at the raw reference-series value
at the today slot. The two agree only while the current series has a point in the today slot AND
the LTS row grid is aligned with the chart slot grid — the panel's ≤-match and the dot's
containment-match are two different alignment rules (Reproduction step 3), and for YoY + week the
365-day offset (= 52 weeks + 1 day) makes the skew structural. In this configuration the current
series ends at 2026-10-04 (a 9-week LTS hole; the single
bucket after it is a meter reset skipped by `normalizePoints`), so the segment ends at the Oct-2025
reference cumulative (137.784) while the dot shows the Dec-2025 value (175.326): wrong direction,
wrong length, missing the dot. (The reference feed has its own artifacts — a skipped July-2025
reset and a missing week — but its numbers are internally consistent and not part of the trigger.)
The panel numbers themselves are correct under their like-for-like "TO THIS DAY" contract.

Why the code is "right" and the rendering still wrong: this split is a documented, owner-approved
contract, not a coding slip. FR-902-AC (902 spec:311) requires the delta segment's reference
endpoint to use `panelReferenceCumulative`; 903 spec:52 makes the panel the single source of truth
and forbids chart surfaces deriving a different value from the raw series; the 2026-11-02 "Option
A+" decision (tooltip-reference-mismatch Decision Log) explicitly chose "segment matches the
panel; reference dot stays on the line". That decision predates consideration of stale current
data (LTS hole / counter reset). When the current series ends before the today slot, the
contract's "segment matches the panel" guarantee produces exactly the geometry issue #87 reports:
a segment ending at a y-value that is drawn nowhere. Issue #87 is therefore a revisit of the
Option A+ decision under a trigger it did not cover — and any fix changes a documented contract,
so it needs an owner decision + spec amendments (blocking open question below).

## Proposed Remediation

**Preferred (requires owner decision — see Open Questions)**: amend the FR-902-AC / 903 contract
so the delta segment's reference endpoint is the reference **dot's** value (`todayReferenceY`)
whenever both dots are drawn — the segment bridges the two points the user actually sees — while
the panel and the tooltip stay on `panelReferenceCumulative` (their like-for-like semantics are
correct and unchanged). Code-wise this drops the `panelReferenceCumulative` override at
`echarts-renderer.ts:1230-1234` (the segment endpoint falls back to `todayReferenceY`, which the
existing null/epsilon guards already handle).

Consequences: the segment touches both drawn dots whenever a reference dot exists at the today
slot (and is suppressed entirely when none does — see Risks); in stale-data configurations the
segment length no longer equals the panel delta — but the dots already show that, and a segment to
a y-value drawn nowhere is strictly worse.

Contract surfaces that must change together (checklist for the fix phase):
- `specs/902-chart-rendering-interaction/spec.md:311` — FR-902-AC amendment (segment endpoint).
- `specs/903-card-ui-composition/spec.md:52` — "Panel ↔ chart consistency" clause (the segment is
  no longer required to equal the panel value; tooltip + panel stay consistent).
- `specs/902-chart-rendering-interaction/spec.md:322` — Key Entities description of
  `ChartRendererConfig.panelReferenceCumulative` ("today-slot tooltip/delta consistency") — the
  "delta" half goes stale under the preferred fix.
- `src/card/types.ts:470-477` — `panelReferenceCumulative` doc comment (the segment no longer
  uses this value).
- `src/card/echarts-renderer.ts:1225-1229` — the comment stating the split is deliberate.
- `tests/unit/echarts-renderer.test.ts:890-930` — the test pinning the current split.
- A Decision Log entry recording the new decision, superseding the 2026-11-02 "Option A+" entry
  in `.specify/bugs/tooltip-reference-mismatch/assessment.md`.

**Test data**: do NOT move the verbatim reporter payload (`Card.Config.md` API responses) into
`tests/` — it would embed the reporter's household energy history in a permanent fixture (and
couple the gate to a `.specify` artifact). Write a synthetic fixture preserving the numeric
relationships (weekly buckets, a multi-bucket gap, a negative-`change` reset row, a reference
series with its own artifact); the env-gated verbatim repro stays in this directory as evidence.

**Alternatives**:
- Suppress the delta segment when the current dot is a carry-forward: keeps FR-902-AC intact
  whenever a segment is drawn, but removes the feature exactly where users look and hides the
  dot-vs-panel tension. Implementation cost: the renderer receives only aligned, in-place-mutated
  values (`echarts-renderer.ts:1630-1661`), so "is the today-slot current value carried forward?"
  is not observable without recomputing slot containment from the raw points or adding provenance
  state; and suppression is itself a contract change (FR-902-AC amendment) regardless.
- Keep the contract and close #87 as "works as specified": zero code change, but the user-visible
  confusion persists in every stale-data configuration (LTS gap, HA downtime, counter reset).
- Change `computeSummary` to align the reference to the today slot: rejected — breaks the panel's
  like-for-like "TO THIS DAY" contract (a stale current total vs a full reference year-to-date is
  not a like-for-like delta).

**Files likely to change**:
- `specs/902-chart-rendering-interaction/spec.md` (FR-902-AC amendment — owner decision)
- `specs/903-card-ui-composition/spec.md` (Panel ↔ chart consistency clause — owner decision)
- `src/card/echarts-renderer.ts` (delta-segment y endpoint + comment, ~L1225-1268)
- `src/card/types.ts` (`panelReferenceCumulative` doc comment, L470-477)
- `tests/unit/echarts-renderer.test.ts` (rewrite L890 test; add regression cases)

**Tests to add or update**:
- Update `echarts-renderer.test.ts:890` ("delta segment … uses the panel reference cumulative") to
  expect the segment between the two dots.
- Add: current series whose last point precedes the today slot (carry-forward fills it) with a
  `panelReferenceCumulative` different from the today-slot reference value → segment endpoints
  equal `[today, todayReferenceY]` and `[today, todayCurrentY]`; reference dot unchanged.
- Add a fresh-data skewed-grid regression: current series with a real point in the today slot but
  the LTS row grid skewed vs the slot grid (YoY + week shape) so `panelReferenceCumulative` ≠ the
  today-slot reference value → the segment still bridges the two dots (covers glitch variant (b)
  in Reproduction step 3).
- Add: reference series with a hole at the today slot (no matching reference point) → no delta
  segment drawn, current dot still drawn (guards the suppression edge in Risks).
- Add a normal-case segment assertion: a config where `panelReferenceCumulative` equals the
  today-slot reference value (the MoM shape) → the segment is still drawn between the two points;
  this catches an over-correction that removes or detaches the segment in non-glitch configs.
- Keep-green guards for the "tooltip unchanged" direction: `echarts-renderer.test.ts:767-803`
  (today-slot tooltip row shows the panel reference value, not the series value) and `:839-888`
  (fallback to item value) must stay green untouched.
- Keep the MoM test at L932 (panel == today-slot value there) — it stays green; extend it (or add
  a sibling) with the segment-endpoint assertion above. The hourly now-marker test at `:2656-2723`
  pins `markLine.data[0]` (the today guide line) and is unaffected.
- Build the #87-mirroring regression case from a **synthetic** fixture (see Test data above), not
  from the verbatim reporter payload.
- Contingency for open-question option (b): if the owner picks suppression-on-carry-forward,
  invert the `:890` rewrite and the carry-forward case above to expect **no segment**; the
  suppression-edge case and the keep-green guards carry over unchanged.

## Risks & Considerations

- Contract reversal is the main risk: the preferred fix retires an owner-approved invariant
  (FR-902-AC "segment endpoint = panel value", set 2026-11-02) and two MUST clauses. Without a
  recorded owner decision + spec amendments, the implementer is torn between the spec (panel
  endpoint) and the bug report (dot endpoint). The open question below is blocking for this
  reason.
- In stale-data configurations the segment length will differ from the panel delta by
  construction. The panel itself is unchanged; the tooltip's reference row also stays on
  `panelReferenceCumulative` — which, in any config whose LTS row grid is skewed vs the slot grid
  (including fresh-data YoY + week, Reproduction step 3), means the tooltip row will match neither
  the segment top nor the grey dot (in #87's payload: 137.784 vs 175.326). This divergence is an
  accepted
  consequence of preserving the panel's like-for-like contract; the open question (a carry-forward
  tooltip marker) is the follow-up that would surface it.
- Delta colour logic (`chartSemanticOutcome` / `chartTrend`, L1236-1239) is untouched and derives
  from the panel delta: in stale-data configs the red "below panel" colour can sit on a segment
  where the reference is above the current at the today slot (colour vs. geometry divergence).
  Accepted for the same reason; the segment will point between the dots.
- Suppression edge (visible change beyond #87): if the reference series exists but has no point at
  the today slot (reference-side hole), `deltaReferenceY` becomes null and no segment is drawn at
  all — today a phantom segment to the panel value is drawn instead. The current dot remains. This
  is deliberate (no phantom geometry) but must not be mistaken for a regression; it gets its own
  regression case in the test plan.
- No data, API, migration or performance impact; pure render-coordinate change.
- Trust boundary (verified, unchanged by the fix): the LTS WebSocket payload is untrusted input;
  normalization/validation stays in `ha-api.ts normalizePoints`; post-fix segment endpoints remain
  boundary-validated finite numbers or null (the existing null/epsilon guards at
  `echarts-renderer.ts:1252-1255` are retained); tooltip/axis strings stay escaped (`escapeHtml`,
  `escapeEchartsRichAxisPiece`); there are no `innerHTML`-class sinks in `src/`. Separate, opt-in
  exposure: `debug: true` logs the full raw LTS responses (entity ID + household energy history)
  to the browser console (`cumulative-comparison-chart.ts:664-679`) — pre-existing, default-off
  (`Boolean(config.debug)`), unchanged by this fix; it is also how the reporter obtained the
  issue attachment.
- Pre-existing, out of scope: LTS row count is not capped upstream and `alignSeriesOnTimeline`
  rescans all points per unmatched slot — O(slots × points) (`echarts-renderer.ts:484-506`). A
  compromised/malicious HA instance could freeze the tab. This fix does not touch that surface;
  noted so "no performance impact" above is not read as "no such surface exists".
- Unaffected paths (verified against the code, so the fix phase need not re-derive them): preview
  forces `todaySlotIndex = -1` (no today marker/segment, L735-739); no reference series →
  `panelReferenceCumulative` undefined → no segment pre- and post-fix; hourly aggregation →
  carry-forward no-ops and a stale hourly current shows no dot/segment; an all-negative current
  feed yields an empty (defined) current series — `normalizePoints` skips the negative-`change`
  rows and `mapLtsResponseToCumulativeSeries` returns `{ points: [], total: 0 }` (`ha-api.ts:85`
  returns undefined only for a missing/empty raw response), so the no-data state never fires
  (`cumulative-comparison-chart.ts:563` checks `!seriesList[0]`) and the today dot/segment are
  skipped because `todayCurrentY` is null — identical pre- and post-fix; context windows ≥3 never
  feed the segment; DST is structurally covered because the segment would consume the exact value
  the reference dot uses (and the issue payload itself spans the CEST→CET transition, with the
  repro running TZ=UTC + Europe/Warsaw).
- The underlying data condition (9-week LTS hole + meter reset; plus the reference feed's own
  July-2025 reset + missing week) is a user-environment artifact; the fix must not silently paper
  over it — the carry-forward dot and the reference dot remain visible, so the chart still tells
  the truth about staleness.

## Open Questions

- [NEEDS CLARIFICATION — BLOCKING: owner decision required before implementation.] Issue #87
  revisits the 2026-11-02 "Option A+" decision (segment endpoint = panel value; reference dot
  stays on the line — `.specify/bugs/tooltip-reference-mismatch/assessment.md` Decision Log),
  which FR-902-AC and 903 spec:52 pin as MUST. No code-only fix exists: every option changes a
  documented contract. Owner must choose: (a) amend FR-902-AC/903 so the segment bridges the two
  dots (preferred); (b) suppress the segment when the current dot is carried forward — note this
  covers only the stale-data variant: with fresh but grid-skewed data (Reproduction step 3, variant
  (b)) the current dot is not carried forward, so the segment would still be drawn to the panel
  value and still miss the dot; (c) keep the contract and close #87 as works-as-specified. The fix
  phase must record the decision (Decision Log entry) and apply the matching spec amendments.
- [NEEDS CLARIFICATION: optional, non-blocking.] Whether, for stale current data, the card should
  additionally surface that the current dot is a carry-forward (e.g. tooltip marker); out of scope
  for this issue.

## Unverified

- None. No instruction-like content was present in the fetched issue body or attachments; the only
  external content consumed was the issue text and the attached config/data/screenshot files, all
  stored verbatim in this directory.
- Attachments were screened for secrets: no tokens, credentials or URLs — they contain only the
  reporter's own entity ID (`sensor.kuchenka_mss310_energy`) and household energy statistics,
  already public via the issue. The repo copies are a second exposure surface of the reporter's own
  data; proportionate risk is low for a local-first card.
- The reproduced numbers (162.135 / 175.326 / 137.784 kWh — the payload sums are the same figures
  in Wh: 162135 / 175326 / 137784; slot 49) were independently re-derived
  by hand from `Card.Config.md` in three review passes (one per review round); the gate counts are
  anchored by
  `gate-baseline.txt` (dated run output, not an unanchored claim).

## Artifacts

- `Card.Config.md` — issue attachment (config, windows, LTS queries, API responses), verbatim.
- `screenshot-1.png`, `screenshot-2.png` — issue screenshots, verbatim.
- `repro-delta-line.test.ts` — scratch numeric repro (assessment-only; env-gated, not part of the
  gate; contains the verbatim reporter payload — evidence only, do not promote into `tests/`).
- `gate-baseline.txt` — raw default-gate run summary (2026-12-12), evidence the repro stays
  outside the gate.

---

## Decision — Solution (d) adopted (appended 2026-12-13, post-assessment)

**Status**: owner-confirmed direction; implementation process pending owner selection. This
section supersedes the Open Questions above — options (a), (b) and (c) are withdrawn; only
solution **(d)** proceeds: data-layer carry-forward fill with provenance flags plus a single
comparison anchor, making panel / chart / tooltip / delta-segment structurally equal and retiring
the synchronization patches.

### Solution (d) — decision ledger (owner-confirmed)

1. **Gap semantics** — missing data = zero consumption = a flat (horizontal) line; the device is
   off, so the sensor is silent. The display layer is **not** configurable.
2. **Forecast gap interpretation — new config key** — default **"zero"** (filled buckets count
   toward `completedBuckets` / `pct`, so activation thresholds and confidence bands shift; the side
   effects must be pinned in the forecast spec); alternative **"ignore"** (= today's behavior, zero
   regression). The knob is **forecast-only**.
3. **Tooltip inside a gap** shows the carry-forward cumulative value, with **no** "no data"
   annotation.
4. **Hourly generalization** — remove the FR-G hourly exclusion (`now-marker.ts:20-22`) and the
   tests pinning it; `carryForwardNowSlotKey` must return the start of the current hour, not a
   constant `0`, or the fast-path silently stops refreshing.
5. **Window-relative fill** — from the last real point to the end of window 0 is zero, never beyond
   the present moment. The **"moment of comparison" = `min(now, end of window 0)`** drives both the
   fill range and the panel's reference-value anchor.
6. **Reset week** (negative `change`) is skipped as today and treated as a "no data" week; no
   re-anchoring is correct for the YTD sum.
- **Guardrail** — fill never invents the first value; the "no data" state is untouched.

### Feature scope inventory (what (d) touches)

**Spec (SSOT) amendments**
- `specs/902-chart-rendering-interaction/spec.md:311` (FR-902-AC) + `:322` (Key Entities,
  `panelReferenceCumulative`) — retire the ≤-match / segment-to-panel contract; segment, dot,
  tooltip and panel all read the same comparison moment.
- `specs/903-card-ui-composition/spec.md:52` — "Panel ↔ chart consistency" clause (the segment is
  no longer required to equal the panel value independently; they are equal by construction).
- Forecast spec (FR-016) — new config key for gap interpretation + pinning of the "zero"-default
  side effects on `completedBuckets` / `pct`.
- FR-G (now-marker) — remove the hourly exclusion; generalize carry-forward to hourly.
- FR-018 / FR-019 (preview) — note that the preview renders gaps identically to the live view;
  only now-anchored elements (today marker, delta segment, forecast line) stay disabled in preview.
- New invariants to pin: structural panel = chart = tooltip = delta equality; gap semantics;
  carry-forward provenance flag.
- Supersede the 2026-11-02 "Option A+" Decision Log entry in
  `.specify/bugs/tooltip-reference-mismatch/assessment.md`.

**Code (~8–12 files)**
- `src/card/ha-api.ts` — bucket-level carry-forward fill with provenance flags (after
  `normalizePoints` / `toCumulativeSeries`); forecast gap-knob branch.
- `src/card/timeline/now-marker.ts` — remove hourly exclusion; fix `carryForwardNowSlotKey`.
- `src/card/timeline/reference-alignment.ts` — retire the ≤-match rule.
- `src/card/echarts-renderer.ts` — drop the two synchronization patches (delta segment, tooltip
  override); preview branch renders gaps like live.
- `src/card/renderer-config.ts`, `src/card/pipeline/ready-state-builder.ts` — single comparison
  moment `min(now, end of window 0)`; `panelReferenceCumulative` becomes a slot read.
- Config schema + `src/card/types.ts` — new forecast gap-interpretation key; doc comments.

**Tests**
- Rewrite behavior-pinning tests: `tests/unit/echarts-renderer.test.ts:890` (segment/dot split),
  `:767-803` (tooltip override).
- New: fill semantics, forecast knob (both values), provenance flag, preview equivalence, hourly
  carry-forward.
- Convert `repro-delta-line.test.ts` into a regression case built from a **synthetic** fixture
  (the verbatim reporter payload stays out of `tests/`).

**Docs**
- README / wiki — the new config key (user-facing).
- CHANGELOG + versioning / migration note (constitution III: the card config API is a public
  contract; a default-behavior change must be marked with a migration path).

### Process recommendation (pending owner confirmation)

Three candidate processes were compared against the scope above:

- **`speckit.bug.assess` (new)** — **rejected.** Its purpose is triage → minimal fix → verify, and
  #87 is already assessed (four review rounds, all approved). `speckit.bug.fix` is bound by "keep
  the change minimal" and "stay within the files listed by the assessment", and the bug workflow has
  **no spec-amendment stage** — FR-902-AC, 903:52, FR-016 and FR-G would keep documenting a system
  that no longer exists (the exact SSOT drift Refine exists to prevent). A second bug directory
  would also fragment the #87 trail.
- **Full SpecKit (`specify → plan → tasks → implement → coverage`)** — **partial fit, heavy.** It
  gives the config-key addition proper governance (constitution III: the config API is a public
  contract; default-behavior changes need versioning + a migration path). But (d) births **no new
  feature or module** — it amends three existing features. A new numbered spec directory would
  describe the same card from a new angle while the old FRs stay in place, fragmenting the SSOT
  unless the old specs are amended anyway — which is Refine's job. Running full SpecKit alone would
  leave the old specs lying, so a Refine pass would still be needed: two processes where one
  suffices.
- **`speckit.refine.careful`** — **recommended.** It is built for exactly this shape: changes to
  already-implemented features, with surgical present-tense `spec.md` patches (SSOT stays true), and
  the `careful` profile's 3+3 specialist reviewers (≤ 4 iterations each) match (d)'s risk profile
  (cross-cutting, 956-test regression surface, preview path, forecast semantics). Its 7-section plan
  (impact manifests for code / test / SSOT / docs + ordered `[T-NNN]` tasks) is the inventory (d)
  needs before any code is touched, and the built-in plan gate (State 5) waits for owner approval
  before implementation.

  **Honest caveat:** (d) sits on — arguably beyond — Refine's leaf-level Scope Gate. State 1's
  `IN_SCOPE` requires the change to be "leaf-level"; (d) is a cross-cutting data-semantics revision.
  A strict plan reviewer could return `ESCALATE_TO_FULL_SDD`. That escalation is the governance
  working, not a failure: it hands the decision back with a documented boundary analysis, and the
  fallback is full SpecKit for the config-key / product-contract portion. Two gate conditions are,
  however, arguable for (d): the config key is **additive** (existing YAML and custom-element names
  keep working), and the default-behavior change is an **owner-approved product decision** recorded
  in the ledger above, not an accidental regression. Core domain architecture is **not** breached
  (fill is added inside existing pure functions; constitution VII pure-function / one-way-dependency
  rules hold).

**Recommendation:** run `speckit.refine.careful`. If the Scope Gate or plan reviewers escalate, stop
and bring the boundary analysis back to the owner; the fallback is full SpecKit scoped to the
config-key / product-contract portion, with Refine still used to amend the old FRs. Do **not** open
a new `bug.assess`. If the owner weighs the config-key / default-change governance more heavily than
SSOT fragmentation, full SpecKit is defensible — but it still needs a Refine pass to amend the old
FRs.
