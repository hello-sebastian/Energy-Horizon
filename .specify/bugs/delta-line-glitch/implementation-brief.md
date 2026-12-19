# Implementation Brief — Issue #87, Solution (d)

**Complete input (wsad) for `speckit.refine.careful`.** This document is the single
contract for the implementation. It supersedes nothing in the (d) decision ledger; where
the ledger changes the contract it supersedes the Option A+ test-plan details (§7 marks
the inversions). It expands the owner-confirmed direction recorded in the assessment's
"Decision — Solution (d) adopted" section into a full build brief: problem, root cause,
symptoms, dependencies, target state, spec/code/test/doc impact, invariants, risks, and
the open questions the plan phase must close.

- **Bug**: `delta-line-glitch` (GitHub issue #87, "Delta line glitches")
- **Assessment**: `./assessment.md` (verdict: valid; severity: medium; root cause
  confirmed numerically over three review rounds)
- **Chosen solution**: **(d) only** — data-layer carry-forward fill with provenance
  flags plus a single comparison anchor. Options (a), (b), (c) from the assessment's
  Open Questions are **withdrawn**.
- **Process**: `speckit.refine.careful` (pending owner confirmation; see assessment
  "Process recommendation"). If the Scope Gate or plan reviewers return
  `ESCALATE_TO_FULL_SDD`, stop and bring the boundary analysis back to the owner.
- **Gate baseline**: 956 passed + 1 skipped @ HEAD `0f43988` (`gate-baseline.txt`).
  Repro: `EH_REPRO_87=1 TZ=UTC npx vitest run
  .specify/bugs/delta-line-glitch/repro-delta-line.test.ts`.

---

## 1. Problem and root cause

### 1.1 The defect in one sentence

The "TO THIS DAY" reference **panel value** and the chart's **reference dot** at the
today slot are computed by two *different* alignment rules, so they diverge whenever the
current series does not end inside the today slot — and the delta segment is contractually
pinned to the panel value (FR-902-AC), which makes it point away from the dot the user
reads as "the reference point".

### 1.2 The two alignment rules (verified against source)

There is no single "reference value at today". There are two:

1. **Panel rule — ≤-match to the last *real* current point.**
   `computeSummary` (`src/card/ha-api.ts:190`) sets
   `reference_cumulative = referenceCumulativeAtAlignedCurrentEnd(currentPoints,
   referencePoints, alignOffsetMs)` (`ha-api.ts:200-204`). That function
   (`src/card/timeline/reference-alignment.ts:7`) walks the reference points backwards and
   returns the cumulative of the **last reference point whose aligned timestamp is ≤ the
   last current point's timestamp** (`reference-alignment.ts:28-37`). It is anchored to the
   last *real* current point, **not** to the today slot.

2. **Chart rule — containment-match to the today slot.**
   `alignSeriesOnTimeline` (`src/card/echarts-renderer.ts:463`) maps each timeline slot to
   the point whose `timestamp ∈ [expectedTs, slotEndAbs)` (`echarts-renderer.ts:497-503`).
   The reference dot (markPoint) is drawn at `[todaySlotIndex, todayReferenceY]`, i.e. the
   reference **series value at the today slot** (`echarts-renderer.ts:1224`, markPoint at
   `:1301-1319`).

The two rules agree only while (i) the current series has a real point inside the today
slot **and** (ii) the LTS row grid is aligned with the chart slot grid. Neither holds in
general.

### 1.3 Why the delta segment misses the dot

FR-902-AC (`specs/902-chart-rendering-interaction/spec.md:311`) and the 903
"Panel ↔ chart consistency" clause (`specs/903-card-ui-composition/spec.md:52`) require
the delta segment's reference endpoint to be `panelReferenceCumulative` — the panel value —
so that "the panel is the single source of truth". The renderer honours this at
`echarts-renderer.ts:1230-1234`:

```
const deltaReferenceY =
  rendererConfig.panelReferenceCumulative != null &&
  Number.isFinite(rendererConfig.panelReferenceCumulative)
    ? rendererConfig.panelReferenceCumulative
    : todayReferenceY;
```

The segment is then drawn at the **today slot's x** between `todayCurrentY` and
`deltaReferenceY` (`echarts-renderer.ts:1252-1269`), while the dot sits at
`todayReferenceY`. When the panel value ≠ the today-slot reference value, the segment's
y-endpoint is a value **drawn nowhere** — wrong direction and wrong length, exactly as
reported. This split is a documented, owner-approved contract (2026-11-02 "Option A+"),
not a coding slip; the defect is a **spec-level contract collision**.

### 1.4 The two divergence triggers

- **(a) Stale current series** — the current series ends before the today slot. Causes: an
  LTS data hole, HA downtime, a meter reset inside the bucket (skipped by
  `normalizePoints`, `ha-api.ts:111-114`, because negative `change` = reset), or the LTS
  feed not yet containing the partial bucket. In issue #87 the current series ends
  2026-10-04 (a 9-week hole; the only later bucket is a reset, `change: -234078`).
- **(b) Grid skew with fresh data** — even when the current series *does* reach the today
  slot, the LTS row grid can sit off-grid from the chart slot grid. For year-over-year +
  week the alignment offset is 365 days = 52 weeks + 1 day, so the ≤-match can land one
  reference row earlier than the containment-match. Counterfactual from the #87 payload: a
  fresh point in the today slot would align the panel to the 2025-12-07 row (172.636) while
  the dot stays at the 2025-12-14 row (175.326) — Δ 2.69 kWh, the same symptom at smaller
  magnitude.

In configurations where the current series ends in the today slot **and** the grids align
(e.g. day aggregation on a same-weekday anchor) the two values coincide and nothing looks
wrong — hence the reporter's "sometimes".

---

## 2. Symptoms (user-visible)

1. The red **delta segment** at the today tick is drawn in the wrong direction (reference
   dot above the current dot, segment hanging below into empty space) and with a length
   matching neither dot.
2. The segment **misses the grey reference dot** on the same today line.
3. The panel reference number ("2025 TO THIS DAY") **differs from the value the reference
   dot shows** at the today slot. In #87: panel `137,78 kWh` vs dot `175,326 kWh`
   (panel-vs-dot difference 37,542 / 27,25 %; the delta chip shows +24,351 / +17,67 %,
   which is current 162,135 − panel 137,784).
4. In grid-skewed configurations (including fresh-data YoY + week) the **tooltip reference
   row** matches neither the segment top nor the grey dot, because the tooltip is also
   pinned to `panelReferenceCumulative` (`echarts-renderer.ts:1476-1488`).

---

## 3. Current architecture and dependencies

### 3.1 Data flow (verified)

```
LTS WebSocket response (untrusted)
  └─ extractLtsResults            ha-api.ts:50   (envelope/bare normalization, never throws)
      └─ mapLtsResponseToCumulativeSeries  ha-api.ts:64
          ├─ normalizePoints      ha-api.ts:91   (skips negative `change` = meter reset,
          │                                          ha-api.ts:111-114; sorts ascending)
          └─ toCumulativeSeries   ha-api.ts:168  (running cumulative; total = last value)
              └─ buildReadyState  ready-state-builder.ts:202
                  ├─ alignOffsetMs = alignStart0 − alignStart1   (L221-226)
                  ├─ computeSummary(scaledSeries, alignOffsetMs) (L232)
                  │     └─ referenceCumulativeAtAlignedCurrentEnd  (≤-match, §1.2 rule 1)
                  └─ computeForecast(scaledSeries, forecastPeriodBuckets, alignOffsetMs) (L233-237)
                      └─ buildRendererConfig  renderer-config.ts:136
                            └─ panelReferenceCumulative = state.summary.reference_cumulative (L228)
                                └─ echarts-renderer.update()  echarts-renderer.ts:1572
                                    ├─ alignSeriesOnTimeline (current L1630, reference L1636-1642)
                                    ├─ carryForwardCurrentCumulativeAtNow  L1652-1661  (FR-G, §3.3)
                                    ├─ delta segment  L1222-1269  (patch #1, §1.3)
                                    ├─ reference dot markPoint  L1301-1319
                                    └─ tooltip reference row  L1476-1488  (patch #2)
```

### 3.2 The two renderer synchronization patches (to be retired)

Both patches exist to force the chart surfaces onto the panel value:

- **Patch #1 — delta segment**: `echarts-renderer.ts:1230-1234` (endpoint =
  `panelReferenceCumulative ?? todayReferenceY`), drawn `L1252-1269`, epsilon-guarded by
  `yMaxEps` (`L1252-1255`).
- **Patch #2 — tooltip reference row**: `echarts-renderer.ts:1476-1488` (at the today slot
  the reference row shows `panelReferenceCumulative` instead of the item value; falls back
  to the item value when unavailable).

**Note**: FR-902-AC also mandates omitting the forecast row from the tooltip at the today
slot (`echarts-renderer.ts:1467-1474`, same "A+ (bug: tooltip-reference-mismatch)" tag).
This is **not** a synchronization patch — it stays under (d) (the forecast line still starts
at `todayCurrentY`, so the row would still duplicate the current cumulative). §5's amended
FR-902-AC keeps the omission sentence.

`panelReferenceCumulative` is sourced from `state.summary.reference_cumulative`
(`renderer-config.ts:228`) and typed at `src/card/types.ts:470-477` (doc comment cites
bug `tooltip-reference-mismatch`).

### 3.3 FR-G render-time carry-forward (stays; generalized to hourly)

`carryForwardCurrentCumulativeAtNow` (`src/card/timeline/now-marker.ts:10`) repeats the
last known aligned current cumulative into the "now" slot when the aligned series has no
point there. It **early-returns for `aggregation === "hour"`** (`now-marker.ts:20-22`). The
renderer's `update()` fast path keys on `carryForwardNowSlotKey`
(`now-marker.ts:73`), which **returns the constant `0` for hour aggregation**
(`now-marker.ts:79-81`) precisely because hour carry-forward does not run.

**Dependency / trap**: if the hourly exclusion is removed (ledger item 5),
`carryForwardNowSlotKey` **must** start returning the start of the current hour for hour
aggregation instead of the constant `0` — otherwise the fast-path key never flips when the
hour changes and the renderer silently stops refreshing the carried-forward slot. The two
functions must change together. Governing spec: `900-time-model-windows` — "Now marker and
carry-forward" section (`spec.md:39`), FR-900-G, US-900-3 (`tasks.md:107`), and the
boundary rule "carry-forward MUST NOT extend past the window's nominal `end` or beyond
`timeline[]`" (`900/spec.md:240`). ("FR-G" is the legacy 006-era label used in code
comments; the live spec home is 900.)

### 3.4 Forecast (governing spec: `901-data-pipeline-forecasting`)

`computeForecast` (`ha-api.ts:232`) operates on **buckets**:
`completedBuckets = currentPoints.length − 1` (FR-901-B), `pct = completedBuckets /
periodTotalBuckets`, activation gates `completedBuckets < 3 || pct < 0.05` (FR-901-C),
confidence by `pct` (FR-901-D), time-based split (FR-901-E), `A` = sum of `rawValue` over
`currentPoints[0..completedBuckets-1]` (FR-901-G), `trend = clamp(A/B, 0.2, 5)`,
`forecast_total = A + C*trend` (FR-901-I) **floored at the last current cumulative**
(`ha-api.ts:346-349`, `Math.max(forecast_total, lastCurrentCumulative)` — code-only
behavior pinned by no FR in 901; see §5's amendment note). The forecast **line** on the
chart is a two-point line driven by `forecastTotal`, not by bucket values. `buildReadyState`
is the single pipeline (FR-901-R) and is pinned byte-identical by
`tests/integration/pipeline-characterization.test.ts` (R1 baseline).

### 3.5 Preview (governing spec: `909-timewindow-preview`, FR-018/FR-019)

Preview is the **same** `update()`/align pipeline with `previewMode` +
`previewShift < 0` and `todaySlotIndex = −1` (no today marker, no delta segment, no
forecast line — these are now-anchored and already suppressed in preview).
`_buildPreviewSnapshot` (`cumulative-comparison-chart.ts:724`) fetches real LTS for the
shifted window. Edge case: previewing into the future yields a no-data state. Ledger
decision: **the preview renders gaps identically to the live view**; only the now-anchored
elements stay disabled in preview.

### 3.6 Distinct existing feature — do NOT conflate

`connect_nulls` / `buildDashedNullGapValues` (`echarts-renderer.ts:628`) is an **opt-in
display-layer** feature that visually connects null slots by **linear interpolation**
between the surrounding real points (a dashed slanted overlay). Solution (d) is a
**data-layer** **carry-forward** (flat line = zero consumption). They are different
mechanisms with different semantics; the brief's "fill" always means carry-forward, never
interpolation. The ledger fixes gap semantics as "missing data = zero consumption = flat
line" and makes the **display layer non-configurable** for this.

---

## 4. Target solution (d) — the contract

**Goal**: make panel, chart, tooltip and delta segment **structurally equal** by reading a
single, shared "moment of comparison", and retire the synchronization patches. Fill empty
buckets at the data layer with carry-forward semantics and provenance flags.

### 4.1 Single comparison moment

Define **`comparisonMoment = min(now, endOfWindow0)`**. This single instant drives:
- the **range of the fill** (all empty buckets from the first real point up to **and
  including** the open bucket containing `comparisonMoment`, never beyond the present moment
  and never past the window-0 nominal end — `900/spec.md:240`), and
- the **reference-value anchor for the panel** (replacing the ≤-match-to-last-real-point
  rule).

**Endpoint note**: including the open bucket preserves FR-901-B's `completedBuckets =
currentPoints.length − 1` semantics (the `−1` assumes the last point is the open bucket);
excluding it would require the plan phase to adjust FR-901-B or accept an off-by-one in the
default `"zero"` forecast path.

### 4.2 Data-layer carry-forward fill + provenance

In the data layer (after `normalizePoints` / `toCumulativeSeries`, in `ha-api.ts`), fill
**all empty buckets** — both interior holes (between real points) and the trailing region
(after the last real point) — up to **and including** the open bucket containing
`comparisonMoment` with **zero consumption**
(`rawValue = 0`, cumulative held flat at the last real value), each **tagged with a
provenance flag** distinguishing real from filled buckets. Guardrails (owner-confirmed):
- Fill **never invents the first value** — leading gaps (before the first real point) stay
  empty; the no-data state is untouched.
- A **reset week** (negative `change`, already skipped by `normalizePoints`) is treated as
  a "no data" bucket — it is **not** a real point, so it falls inside the fill range and
  receives the flat carry-forward value; no re-anchoring (correct for the YTD sum).
- **Current series only**: the reference series is **not** filled — reference-side holes
  remain holes (the chart's containment-match yields null for an empty reference slot, and
  the panel anchor degrades to the placeholder; see §10).
- Filled buckets carry `rawValue = 0`, so they contribute nothing to `A`/`B`/`C` sums, but
  they **do** change `currentPoints.length` — see the forecast knob (§4.6).

### 4.3 Retire the ≤-match and the two renderer patches

- Remove the ≤-match reference alignment for the panel: the panel's reference cumulative is
  read at `comparisonMoment` (the same rule the chart uses), so `panelReferenceCumulative`
  becomes **identical to the today-slot reference read**. The ≤-match function
  (`reference-alignment.ts`) is retired or repurposed (plan-phase decision).
- **Remove patch #1** (`echarts-renderer.ts:1230-1234`): the delta segment's reference
  endpoint falls back to `todayReferenceY`, which now equals the panel value by
  construction. Keep the existing null/epsilon guards (`L1252-1255`).
- **Remove patch #2** (`echarts-renderer.ts:1476-1488`): the tooltip reference row reads the
  today-slot reference value, which now equals the panel value. Keep the fallback to the
  item value.
- Update the `panelReferenceCumulative` doc comment (`types.ts:470-477`) and the
  `echarts-renderer.ts:1225-1229` "deliberate split" comment.

### 4.4 Preview

The preview renders gaps **identically** to the live view (same fill). Only the now-anchored
elements remain disabled in preview (today marker, delta segment, forecast line) — already
the case via `todaySlotIndex = −1`. Note FR-018/FR-019 (`909/spec.md:185-186`) and the
FR-021 "panels unchanged in preview" rule are unaffected.

### 4.5 Generalize FR-G to hourly

Remove the hourly exclusion in `carryForwardCurrentCumulativeAtNow`
(`now-marker.ts:20-22`) and the tests pinning it; make `carryForwardNowSlotKey`
(`now-marker.ts:73-93`) return the **start of the current hour** for hour aggregation
instead of the constant `0` (§3.3 dependency). Update the FR-G doc comments and **extend**
the `900-time-model-windows` carry-forward section (`:41`) and FR-900-G (`:273`) to hourly
— the spec currently documents no hourly limitation (`:160` *requires* any limitation to be
documented under FR-900-G); the code's exclusion (`now-marker.ts:20-22`) is the undocumented
grain limitation that `:160` prohibits.

### 4.6 Forecast gap-interpretation config key (new, user-facing)

A **new config key** controls how **filled buckets affect the forecast** — forecast-only:
- **`"zero"` (default)** — filled buckets count toward `completedBuckets` / `pct`. Side
  effects that **must be pinned in the spec**: activation thresholds (FR-901-C), confidence
  bands (FR-901-D), and the `A`/`B`/`C` sums are computed over the **filled** series.
- **`"ignore"`** — filled buckets are excluded from `completedBuckets` / `pct` (= today's
  behavior, zero regression for users who opt in).

The key is **additive** (existing YAML and custom-element names keep working). Because it
changes default forecast output, constitution III (config API is a public contract) requires
a versioning + migration note. **Name and exact shape are a plan-phase decision** (candidates:
`forecast_gap_handling`, `forecast_gaps`); the semantics above are the owner-confirmed
contract. **Invalid-value behavior** (plan-phase decision): follow the codebase's enum-ish
pattern — parse → warn → default to `"zero"` (`cumulative-comparison-chart.ts:260-266`),
not fail-fast (which is reserved for `time_window`/format per FR-904-O). Placement:
`CardConfig` (`types.ts:65-158`), normalization (`config-normalize.ts`), validation per
`904-configuration-surface`; an editor field per `908-editor-full-coverage` **only if** the
owner wants it in the visual editor (plan-phase / owner decision; if declined, document the
key as YAML-only in README/wiki per the `period_offset` precedent — 908 FR-908-P preserves
unmodeled keys verbatim, so non-exposure is compliant, but the "every parameter" doc claims
in 908's guidance (`:394`, `:404`) must be footnoted).

### 4.7 Decision ledger (owner-confirmed — the binding contract)

1. **Gap semantics** — missing data = zero consumption = flat line (device off → sensor
   silent). Display layer **not** configurable.
2. **Forecast gap interpretation** — new config key; default `"zero"` (filled buckets count;
   pin the `completedBuckets`/`pct` side effects in the forecast spec), alternative
   `"ignore"` (= today, zero regression). Knob is **forecast-only**.
3. **Tooltip inside a gap** shows the carry-forward cumulative value, **no** "no data"
   annotation.
4. **Hourly generalization** — remove the FR-G hourly exclusion + its pinning tests;
   `carryForwardNowSlotKey` returns the current-hour start (not constant `0`).
5. **Window-relative fill** — from the last real point to the end of window 0 is zero, never
   beyond the present moment; **`comparisonMoment = min(now, endOfWindow0)`** drives the
   fill range and the panel reference anchor.
6. **Reset week** (negative `change`) skipped as today, treated as "no data"; no re-anchoring
   (correct for the YTD sum).
- **Guardrail** — fill never invents the first value; the no-data state is untouched.

**Note on FR labels**: the assessment's spec-amendment inventory says "Forecast spec
(FR-016)". In the live spec tree FR-016 is 909's per-card preview-state independence
(`909/spec.md:183`) and 911's same-PR domain-doc rule (`911/spec.md:141`) — neither is
forecasting. The live home is **901** (FR-901-A…S); this brief correctly targets 901 in §5.

---

## 5. Spec (SSOT) amendments

Surgical, present-tense edits (Refine's model). Supersede the 2026-11-02 "Option A+"
Decision Log entry in `.specify/bugs/tooltip-reference-mismatch/assessment.md`.

- **`specs/902-chart-rendering-interaction/spec.md`**
  - `:311` FR-902-AC — amend: the delta segment's reference endpoint and the tooltip
    reference row read the **same today-slot reference value** as the panel, because panel
    and chart now share `comparisonMoment`; the "segment endpoint = panel value, dot stays
    on the line" split is retired.
  - `:322` Key Entities — `panelReferenceCumulative` description ("today-slot
    tooltip/delta consistency") becomes "identical to the today-slot reference read".
- **`specs/903-card-ui-composition/spec.md:52`** — "Panel ↔ chart consistency" clause: the
  surfaces are equal **by construction** (single comparison moment), not by the chart
  deriving the panel value.
- **`specs/901-data-pipeline-forecasting/spec.md`** — new FR for the gap-interpretation
  key; pin the `"zero"`-default side effects on FR-901-B (completedBuckets), FR-901-C/D
  (pct/activation/confidence), **FR-901-E** (splitIdx shift via `currentRangeMs` derived
  from `currentPoints[completedBuckets-1].timestamp`), **FR-901-F** (B/C re-partition via
  E), **FR-901-G** (A value stable over filled zeros; rawTrend shifts via B). Reconcile
  with FR-901-O/R (which froze the pre-(d) pipeline for the 911 TD task — (d) intentionally
  changes that behavior). **Note**: the forecast floor (`Math.max(forecast_total,
  lastCurrentCumulative)`, `ha-api.ts:346-349`) is code-only behavior pinned by no FR in
  901; consider pinning it as part of this amendment or explicitly deferring to the plan
  phase.
- **`specs/900-time-model-windows/spec.md`** — carry-forward section (`:41`) / FR-900-G /
  US-900-3: **extend** to hourly (the spec currently documents no hourly limitation; the
  code's exclusion is the undocumented grain limitation `:160` prohibits), and the
  `comparisonMoment` fill bound (already `:240`).
- **`specs/909-timewindow-preview/spec.md`** — note that preview renders gaps identically to
  live (FR-018/FR-019 unchanged; only now-anchored elements stay disabled).
- **`specs/904-configuration-surface/spec.md`** (+ `908` if editor-exposed) — document the
  new key, its default, and the migration note.
- **New invariants to pin** (wherever the plan places them): structural
  panel = chart = tooltip = delta equality; gap semantics (zero consumption, flat);
  carry-forward provenance flag; fill never invents the first value.

---

## 6. Code impact manifest (~10–14 files)

- `src/card/ha-api.ts` — bucket-level carry-forward fill with provenance after
  `normalizePoints`/`toCumulativeSeries`; reference anchor at `comparisonMoment`; forecast
  gap-knob branch (`computeForecast` / its call site).
- `src/card/timeline/reference-alignment.ts` — retire / repurpose the ≤-match rule.
- `src/card/timeline/now-marker.ts` — remove hourly exclusion (`:20-22`); fix
  `carryForwardNowSlotKey` (`:73-93`) to return the hour start.
- `src/card/echarts-renderer.ts` — remove patch #1 (`:1230-1234`) and patch #2
  (`:1476-1488`); update comments (`:1225-1229`); keep null/epsilon guards.
- `src/card/renderer-config.ts` — `panelReferenceCumulative` becomes the `comparisonMoment`
  slot read (`:228`).
- `src/card/pipeline/ready-state-builder.ts` — thread `comparisonMoment` / filled series
  through `buildReadyState` (`:202`).
- `src/card/types.ts` — new config key on `CardConfig` (`:65-158`); `panelReferenceCumulative`
  doc comment (`:470-477`); provenance flag on the point/series model if the plan adds it.
- `src/card/editor/config-normalize.ts` — normalize/default the new key.
- `src/card/cumulative-comparison-chart.ts` — pass `comparisonMoment` inputs; preview path
  unchanged in shape.
- `src/card/picker/attach-picker.ts` — two `buildReadyState` call sites (`:181` real-data
  swap, `:220` `buildPickerDemoState`); picker views inherit fill/comparisonMoment
  semantics identically (no separate decision needed — the picker renders through the same
  renderer pipeline at `:197-198`).
- `src/card/picker-preview.ts` — two `mapLtsResponseToCumulativeSeries` call sites
  (`:273,284`); **conditional on §12-Q4's fill placement** — if the fill lives inside
  `toCumulativeSeries`, this path is affected; if it lives in `buildReadyState`, it is not.

---

## 7. Test impact manifest

**Rewrite behavior-pinning tests** (they currently freeze the collision):
- `tests/unit/echarts-renderer.test.ts:890` — segment/dot split → segment bridges the two
  dots.
- `tests/unit/echarts-renderer.test.ts:767-803` — tooltip override → tooltip reads the
  today-slot reference value (now equal to the panel). **Keep the "exactly two rows"
  assertions** (`:797-799`) — the forecast-row omission at `echarts-renderer.ts:1467-1474`
  stays under (d) (§3.2 note).
- `tests/integration/tooltip-panel-consistency.test.ts` — the integration test pinning the
  exact pre-(d) collision: fixture documents the ≤-match panel rule (`:47-48`), asserts the
  tooltip shows the panel value 15 (`:219`), asserts the today-slot reference value 25
  "must NOT leak into the tooltip" (`:220-221`), asserts `summary.reference_cumulative === 15`
  (`:223`). Under (d) all three assertions **invert**: the panel and tooltip both read the
  today-slot reference value (25 in this fixture). Re-pin the fixture's `summary` to the
  `comparisonMoment` read and invert the leak assertion, per constitution III. **Keep the
  "exactly two rows" assertion** (`:224-226`) — the forecast-row omission stays under (d).
  Cross-check the file's other tests (`:432` preview naming, `:465` custom-window naming) as
  keep-green.
- `tests/unit/echarts-renderer.test.ts:3211-3252` — hourly no-carry-forward test ("hour
  aggregation: carry-forward never runs, so the constant key keeps skipping across hour
  boundaries", `:3243` asserting the early-return an hour later). Fails once
  `carryForwardNowSlotKey` returns the hour start instead of the constant `0`. Rewrite
  alongside `tests/unit/now-marker.test.ts:123-137` (the named pin); note the DST key-flip
  safety property from issue #80 (`now-marker.test.ts:8-16`) must be re-established for the
  hour grain.
- Keep-green guards: `:839-888` (fallback to item value), `:932` (MoM, panel == today-slot
  value), `:2656-2727` (hourly now-marker `markLine.data[0]` — fixture has a point in every
  hourly slot, so carry-forward is a no-op), `tests/unit/renderer-config.test.ts:246`
  (`panelReferenceCumulative` type pin — keep-green if §12-Q6 keeps the field; rewrite if
  removed).

**New tests**:
- Fill semantics: multi-bucket gap (interior + trailing) → flat carry-forward; leading gap
  stays empty (no invented first value); reset week treated as no-data and filled flat
  (inside the fill range, not a real point).
- Single comparison moment: panel reference == today-slot reference dot == tooltip reference
  == delta segment endpoint, in (a) stale-data and (b) fresh-data skewed-grid shapes.
- **Reference-hole suppression**: reference series with a hole at the today slot (no matching
  reference point) → no delta segment drawn, current dot still drawn (guards the suppression
  edge; the brief keeps the null/epsilon guards that produce it, `echarts-renderer.ts:1252-1255`).
- Forecast knob: `"zero"` (filled buckets count toward completedBuckets/pct → activation +
  confidence shift) and `"ignore"` (today's behavior, zero regression).
- Provenance flag distinguishes real vs filled buckets.
- Hourly carry-forward: `carryForwardNowSlotKey` flips per hour; fast-path refreshes; the
  removed hourly-exclusion tests are replaced.
- Preview renders gaps identically to live; now-anchored elements stay disabled.
- Config key normalization: invalid-value fallback to `"zero"` + warn (per §4.6's
  enum-ish pattern); round-trip through `config-normalize.ts`.

**Regression from repro**: convert `.specify/bugs/delta-line-glitch/repro-delta-line.test.ts`
into a regression case built from a **synthetic** fixture preserving the numeric
relationships (weekly buckets, a multi-bucket gap, a negative-`change` reset row, a reference
series with its own artifact). **Do NOT move the verbatim reporter payload
(`Card.Config.md`) into `tests/`** — it would embed the reporter's household energy history
in a permanent fixture and couple the gate to a `.specify` artifact. The env-gated verbatim
repro stays in the bug directory as **historical evidence** — it pins pre-(d) behavior and
will **fail** if run after (d) (its assertions encode the old collision); add a header note
marking it as such, or delete it once the synthetic regression lands.

**Characterization baselines to update consciously**:
`tests/integration/pipeline-characterization.test.ts` (R1, FR-901-R byte-identical),
`tests/unit/ready-state-builder.test.ts`, `tests/unit/ha-api.test.ts` (golden),
`tests/unit/aggregation.test.ts`, `tests/unit/now-marker.test.ts`. Constitution III: these
characterization tests froze current behavior; (d) intentionally changes it, so the baselines
must be deliberately re-pinned, not silently edited.

**Test command**: `npm test` (vitest). Gate must return to 956 passed + 1 skipped baseline
± the intended new/rewritten tests, with the repro still skipped by default.

---

## 8. Documentation impact

- **README / wiki** — the new config key (user-facing): semantics, default `"zero"`,
  alternative `"ignore"`, forecast-only scope, invalid-value fallback. If editor exposure is
  declined (§4.6), document the key as YAML-only per the `period_offset` precedent so the
  "every parameter" doc claims in 908's guidance stay honest. If editor exposure is
  **accepted**, add `editor.*` label + both option labels to all five shipped dictionaries
  (en/pl/de/fr/nl) per 908 FR-908-U (`908/spec.md:235,250`); helper text per FR-908-AB if
  non-obvious.
- **CHANGELOG** — the fix + the new key + **the panel/delta/narrative value shift** for
  stale-data configs (reference anchor now read at `comparisonMoment`; for #87's payload the
  headline panel number moves from 137.784 to the today-aligned reference, and the delta
  flips sign +24.351/17.67 % → −13.191/−7.5 %, which also flips the delta-chip color and
  trend narrative).
- **Versioning / migration note** — constitution III: a default-behavior change to the config
  API must be marked with a migration path (users on `"zero"` see forecast values change;
  **all users** with stale/skewed LTS configs see the panel reference number, delta chip, and
  trend narrative change regardless of the knob).
- Supersede the "Option A+" Decision Log entry in
  `.specify/bugs/tooltip-reference-mismatch/assessment.md`.

---

## 9. Invariants to pin (acceptance criteria)

1. **Structural equality**: panel reference == reference dot == tooltip reference == delta
   segment endpoint, at the today slot, in every config (stale, fresh, skewed, MoM, YoY)
   **where the reference series has a point at the comparison moment**. Carve-out: when the
   reference has a hole at `comparisonMoment`, the panel anchor degrades to the placeholder
   (`--- <unit> | -- %`), the delta segment is suppressed (null/epsilon guards retained),
   and the tooltip reference row falls back to the item value — equality is undefined in
   this config.
2. **Gap semantics**: an empty LTS bucket **within the fill range** (interior holes between
   real points, or the trailing region after the last real point, up to **and including** the
   open bucket containing `comparisonMoment`) renders as a flat carry-forward line (zero
   consumption), never interpolated, never a crash. Leading gaps (before the first real
   point) stay empty.
3. **Provenance**: a filled bucket is distinguishable from a real bucket in the data model.
4. **No invented first value**: leading gaps stay empty; the no-data state is unchanged.
5. **Forecast knob**: `"zero"` counts filled buckets toward completedBuckets/pct (and the
   pinned activation/confidence effects); `"ignore"` reproduces today's forecast exactly.
6. **Hourly carry-forward**: the now-slot key flips exactly when the hour changes; the
   fast-path never serves a stale carried-forward value.
7. **Reset week**: a negative-`change` bucket contributes no data and triggers no
   re-anchoring; it falls inside the fill range and receives the flat carry-forward value.
8. **Trust boundary unchanged**: LTS payload stays normalized in `ha-api.ts normalizePoints`;
   segment endpoints stay boundary-validated finite numbers or null; tooltip/axis strings
   stay escaped; no new `innerHTML`-class sinks.

---

## 10. Risks and edge cases

- **Contract reversal is the main risk**: the fix retires an owner-approved invariant
  (FR-902-AC, set 2026-11-02) and two MUST clauses (902:311, 903:52). The owner decision +
  spec amendments in §5 are what make this legitimate; without them the implementer is torn
  between spec and bug report.
- **Default forecast behavior changes** under `"zero"`: forecast values shift for existing
  users. Mitigation: the `"ignore"` opt-out + the migration note (§8).
- **Fast-path staleness**: removing the hourly exclusion without fixing
  `carryForwardNowSlotKey` silently freezes the hourly carry-forward (§3.3). The two must
  change together; pin with a test.
- **Grid skew (variant b)**: the fix must hold when the LTS grid is off-grid from the slot
  grid even with fresh data — covered by a dedicated regression shape (§7).
- **Characterization baselines**: silently editing frozen baselines would hide regressions;
  re-pin deliberately (§7).
- **Out of scope (pre-existing, do not fix here)**: LTS row count is not capped upstream and
  `alignSeriesOnTimeline` rescans points per slot — O(slots × points)
  (`echarts-renderer.ts:484-506`); `debug: true` logs raw LTS responses to the console
  (`cumulative-comparison-chart.ts:664-679`, default-off). Both noted so "no performance
  impact" is not read as "no such surface exists".
- **Underlying data condition** (9-week LTS hole + meter reset; reference feed's own July-2025
  reset + missing week) is a user-environment artifact; the fix must not paper over it — the
  carry-forward dot and reference dot remain visible so the chart still tells the truth about
  staleness.
- **Reference-side hole now degrades the panel**: under (d) the panel anchor becomes a slot
  read at `comparisonMoment`; if the reference has no point there, the read returns null →
  `reference_cumulative` undefined → the delta chip degrades to the `--- <unit> | -- %`
  placeholder and the narrative loses its trend. This is a **behavior change beyond #87**
  (today's ≤-match backward loop returns `undefined` when no aligned reference point precedes
  the current end — `reference-alignment.ts:38-39` — which already happens in rare cases with
  a non-empty reference); the assessment flagged the reference-feed artifacts and planned a
  regression test for the suppression edge (§7), but the panel-placeholder consequence is not
  listed in §11's out-of-scope — it is an **intended** consequence of the anchor move, not a
  regression.

---

## 11. Out of scope

- Options (a), (b), (c) — withdrawn.
- Changing the panel's like-for-like "TO THIS DAY" semantics (the panel stays a like-for-like
  delta; (d) aligns the *reference anchor*, not the panel's meaning).
- `connect_nulls` / dashed interpolation (§3.6) — a separate display feature, untouched.
- The pre-existing performance and `debug`-logging surfaces above.
- Surfacing a "carry-forward" marker in the tooltip beyond the plain value (ledger item 3:
  no "no data" annotation) — the optional follow-up from the assessment stays out.

---

## 12. Open implementation questions for the plan phase

1. **Exact `comparisonMoment` reference read**: which function computes the reference
   cumulative at `comparisonMoment` — a repurposed `reference-alignment.ts`, or a slot read
   sharing `alignSeriesOnTimeline`'s containment rule? (Must be the *same* rule the chart
   uses, or the skew variant survives.)
2. **Provenance representation**: a flag on `TimeSeriesPoint` (`types.ts:227-232`), a
   parallel structure, or a wrapper. **Verified**: the flag **does** survive unit scaling —
   `applyUnitScalingToSeries`'s `scalePoint` spreads the input point (`{ ...p, value,
   rawValue }`, `unit-scaler.ts:401-410`), so any extra field passes through untouched;
   filled points carry `rawValue = 0`, which scales to `0 * factor = 0`. The remaining
   choice (flag vs parallel structure vs wrapper) is unaffected by this evidence.
3. **New config key name + shape** (§4.6) and whether it is editor-exposed (908).
4. **Fill placement**: inside `toCumulativeSeries`, a new step between normalize and
   cumulative, or in `buildReadyState` — chosen so `computeSummary`/`computeForecast` read
   the filled series and the render-time alignment finds complete data. **Note**: this
   decision also determines whether the 909 preview series (`opts.preview` in
   `cumulative-comparison-chart.ts:778/:796` → `ready-state-builder.ts:266-273`) is filled
   — under the `buildReadyState` placement, the builder must also fill `opts.preview.series`
   to satisfy §4.4 ("preview renders gaps identically to the live view"); the picker
   inherits fill via `attach-picker.ts:181` under either placement. Additionally,
   `comparisonMoment` must be threaded into the `mapLtsResponseToCumulativeSeries` chain
   (its current signature carries no window/moment input) for the `toCumulativeSeries`
   option.
5. **FR-901-O/R reconciliation**: how the (d) behavior change is recorded against the FRs
   that froze the pre-(d) pipeline for the 911 TD task.
6. **`panelReferenceCumulative` fate**: keep the field (now equal to the slot read) or remove
   it entirely once panel and chart share `comparisonMoment`? (Removal touches the renderer
   config + tests; keeping it is the smaller diff.)
7. **Reference-hole behavior**: when the reference has no point at `comparisonMoment`, the
   panel anchor degrades to the placeholder and the delta segment is suppressed (§9
   invariant 1 carve-out, §10). Confirm this is the intended behavior and pin the display
   semantics in the amended FR-902-AC text.

---

*This brief is the complete wsad for `speckit.refine.careful`. The plan phase turns §12 into
decisions and §4–§9 into ordered `[T-NNN]` tasks; no code is edited before the plan gate
(State 5) owner approval.*