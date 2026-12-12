# Bug Fix: Chart update skip no longer re-serializes the full dataset

- **Slug**: update-skip-reserialization
- **Fixed**: 2026-12-09
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Added an O(1) identity-and-fingerprint fast path at the top of `EChartsRenderer.update()`: when the series and timeline identities, the config+theme value fingerprint, and the carry-forward "now"-slot key are all unchanged, `update()` returns **before** the alignment, carry-forward, stringify, and `setOption` work that issue #80 identified as O(n) per `hass` tick. The existing value-hash path is kept verbatim as the fallback for everything the fast path does not prove unchanged. A new O(1) `carryForwardNowSlotKey` helper mirrors `buildTimelineSlots`' anchoring so the key flips when — and never before — the slot containing "now" changes (Luxon wall-clock arithmetic, DST-safe, pinned against the real slot builder).

## Changes

| File | Change | Notes |
|------|--------|-------|
| `src/card/echarts-renderer.ts` | modified | Four private fast-path fields beside `lastHash` (`lastFastSeries`, `lastFastTimeline`, `lastFastCfgKey`, `lastFastNowKey`); fast-path check at the top of `update()`; `resolveChartTheme` hoisted from mid-path into the fast path (theme snapshot joins the fingerprint); the single `Date.now()` read is reused for the now-key and the existing carry-forward call |
| `src/card/timeline/now-marker.ts` | modified | New exported `carryForwardNowSlotKey(aggregation, windowStartMs, nowMs, timeZone)` — O(1), co-located with `carryForwardCurrentCumulativeAtNow` so both share one file and one set of slot-anchoring assumptions (see Deviations) |
| `src/card/timeline/index.ts` | modified | Re-export `carryForwardNowSlotKey` |
| `tests/unit/echarts-renderer.test.ts` | added tests | 7 fast-path tests (new `describe` at end of file), including an `alignSeriesOnTimeline` spy that proves the skip happens **before** the O(n) alignment pass |
| `tests/unit/now-marker.test.ts` | new file | 6 tests pinning the key's safety property against the real `buildTimelineSlots` + `findTimelineSlotContainingInstant` pair across DST transitions |

## Diff Highlights

```diff
   update(...): void {
     if (!this.instance) return;
 
+    const nowMs = Date.now();
+    const theme = this.resolveChartTheme(rendererConfig);
+    const cfgKey = JSON.stringify({
+      ...rendererConfig,
+      fullTimeline: undefined,
+      previewSeries: undefined,
+      theme
+    });
+    const nowKey = carryForwardNowSlotKey(
+      comparisonSeries.aggregation ?? "day",
+      rendererConfig.currentWindowStartMs,
+      nowMs,
+      rendererConfig.haTimeZone ?? "UTC"
+    );
+    if (
+      this.lastFastSeries === comparisonSeries &&
+      this.lastFastTimeline === fullTimeline &&
+      this.lastFastCfgKey === cfgKey &&
+      this.lastFastNowKey === nowKey
+    ) {
+      return;
+    }
+    this.lastFastSeries = comparisonSeries;
+    this.lastFastTimeline = fullTimeline;
+    this.lastFastCfgKey = cfgKey;
+    this.lastFastNowKey = nowKey;
+
     const t0 = fullTimeline[0] ?? 0;
     ...  // unchanged full-hash fallback path below
```

```diff
 // src/card/timeline/now-marker.ts — new O(1) key
+export function carryForwardNowSlotKey(
+  aggregation: WindowAggregation,
+  windowStartMs: number | undefined,
+  nowMs: number,
+  timeZone: string
+): number {
+  if (aggregation === "hour" || windowStartMs == null) {
+    return 0;
+  }
+  const zone = { zone: timeZone };
+  const now = DateTime.fromMillis(nowMs, zone);
+  if (aggregation === "day") {
+    return now.startOf("day").toMillis();
+  }
+  if (aggregation === "month") {
+    return now.startOf("month").toMillis();
+  }
+  return Math.floor(
+    now.diff(DateTime.fromMillis(windowStartMs, zone), "weeks").weeks
+  );
+}
```

Design facts established before writing code (all pinned by tests):

- **Luxon 3.7.2 `plus({ weeks: 1 })` steps in wall-clock time across DST** (verified: 2026-03-02T00:00 EST + 1 week = 2026-03-09T00:00 EDT, delta 601 200 000 ms ≠ 7 days). A uniform `floor((now − windowStart) / 7d)` key would therefore drift from the real slot grid (fall-back drift can leave a multi-day stale window). `DateTime.diff(start, "weeks").weeks` returns **fractional wall-clock weeks**, so `Math.floor(diff.weeks)` is an exact O(1) week key — verified against the real slot builder across both 2026 DST transitions.
- **The renderer never reads `rendererConfig.fullTimeline` or `rendererConfig.previewSeries`** (grep-verified): the drawn data comes from the identity-checked `update()` arguments, and both call sites (`cumulative-comparison-chart.ts` ready path :524 and preview path :505) pass the same array/object to `update()` and embed it in the config. Stripping both from the fingerprint cannot miss a change — and the preview embed is a whole series object, so leaving it in would reintroduce O(n) serialization in preview mode.
- **`update()` resolves the theme from live HA CSS tokens** (`resolveChartTheme`, a fixed set of `getPropertyValue` reads — O(1)), which can change without the config object changing. The theme snapshot must join the fingerprint or a theme switch would freeze the chart.
- **Hour aggregation has no carry-forward** (`carryForwardCurrentCumulativeAtNow` early-returns), so its aligned values cannot depend on "now" → constant key 0; same for a missing window start (the carry-forward guard never passes). Conservative misses are safe: they fall through to the hash path, which skips correctly.
- **The "today" marker semantics are preserved exactly**: the old hash never included `Date.now()`, so the marker only refreshed when rendered values changed (via carry-forward) or another input changed. The now-key is a cheap proxy for the carry-forward output; for hour aggregation both old and new paths freeze the marker identically.

## Tests Added or Updated

- `tests/unit/now-marker.test.ts` (new, 6 tests) — `assertKeyFlipsWithSlot` walks a window in fine steps and asserts **key flips ⇔ slot flips** against the real `buildTimelineSlots` + `findTimelineSlotContainingInstant`: day across the 2026-03-08 spring-forward, week across spring-forward and fall-back (2026-11-01), month across a transition; plus hour = constant key and missing-window-start = constant key.
- `tests/unit/echarts-renderer.test.ts` → "identical inputs: skips setOption AND the alignment pass" — `alignSeriesOnTimeline` spy proves the repeat update returns **before** the O(n) walk (the observable point of issue #80), not merely at the hash. **Fails pre-fix.**
- → "equal-contents series with a new identity: fast path misses, hash fallback still skips" — identity check is conservative; the pre-existing value hash still suppresses `setOption`.
- → "config value change: re-renders despite unchanged series/timeline identities" — `precision` change forces a re-render.
- → "carry-forward: crossing the now-slot boundary re-renders (day aggregation)" — fake timers move "now" from the last hour of slot 1 into slot 2 (whose aligned value is null → the fill changes the rendered values); same identities/config, must re-render.
- → "hour aggregation: constant key keeps skipping across hour boundaries" — an hour later, unchanged inputs still skip (carry-forward cannot run for hour).
- → "timeline identity change with different contents: re-renders".
- → "config fingerprint excludes the embedded fullTimeline/previewSeries" — configs differing **only** in the embedded timeline array and a whole preview series object skip; **fails pre-fix** (the old hash embedded `cfg` wholesale).
- Pre-existing "Theme snapshot in update() hash" test (theme token change → re-render) — initially **failed** against the first draft of this fix (config-only fingerprint), proving the test caught the regression; fixed by hoisting `resolveChartTheme` into the fingerprint. It passes now.

## Local Verification

- `npm test` (`TZ=UTC vitest run`) → **949/949 passed** (78 files) = 938 baseline + 11 new tests; no existing test broke.
- `npm run typecheck` → clean. `npm run lint` → clean.
- **Fails-before-fix check**: `git stash push` of the three src files + `TZ=UTC npx vitest run tests/unit/echarts-renderer.test.ts -t "Issue #80"` → exactly the two fix-pinning tests fail on the pre-fix code ("skips setOption AND the alignment pass" — alignment ran twice; "fingerprint excludes the embedded fullTimeline/previewSeries" — `setOption` fired); the five render-direction pins pass pre-fix as expected (the old hash path already made those decisions correctly). `git stash pop` → 64/64 again.
- **Unpinned-TZ run** (shell TZ, not the repo gate): 4 failures — `build-full-timeline` (1), `format-period-label` (1), `time-windows-presets-golden` (2). Verified **pre-existing** by re-running with the fix stashed: identical 4 failures on HEAD. Same family as the follow-ups recorded in `month-aggregation-timezone/fix.md`; the repo gate pins `TZ=UTC`, under which everything passes.

## Deviations from Assessment

1. **Scope expansion (logged)** — the assessment listed `src/card/echarts-renderer.ts` + `tests/unit/echarts-renderer.test.ts`. New evidence forced two more src files and one new test file: the O(1) now-slot key lives in `src/card/timeline/now-marker.ts` (+ `index.ts` re-export) because `echarts-renderer.ts` has no Luxon import and duplicating the slot-anchoring math in the renderer would invite drift from `buildTimelineSlots`; the empirical Luxon DST finding (wall-clock week stepping) made a dedicated test file (`tests/unit/now-marker.test.ts`) necessary to pin the key against the real slot builder.
2. **Theme snapshot in the fingerprint** — the contract said "config fingerprint with `fullTimeline` stripped". The pre-existing theme-snapshot test proved `update()` also depends on **live CSS tokens** that are not in `rendererConfig`; a config-only fingerprint would freeze the chart on a theme switch (the assessment's own stated risk). `resolveChartTheme` is O(1) and was already called on every update before the hash check, so hoisting it into the fast path adds no per-update cost.
3. **`previewSeries` also stripped** — the assessment mandated stripping only `fullTimeline`. The preview call site embeds the entire series object in the config (`cumulative-comparison-chart.ts:501`); the renderer never reads it (grep-verified), and the identity invariant holds at both call sites. Stripping it keeps preview mode O(1)-checked as well; pinned by the fingerprint-exclusion test.

## Follow-ups

- The assessment's three open questions remain owner decisions, untouched by this fix: (a) before/after benchmark at the 5 000-point cap (assessment did not recommend), (b) element-level `_buildRendererConfig` memoization (assessment indicated renderer-side only), (c) including `labels` in the dedupe key (pre-existing gap, explicitly out of scope).
- Changelog entry is optional here — no user-visible behavior change (pure performance path); unlike `month-aggregation-timezone`, nothing moves on screen.
- The 4 pre-existing unpinned-TZ failures (label formatting / frozen golden boundaries) are a separate bug family — see `month-aggregation-timezone/fix.md` follow-ups; not a regression from this fix.
- Changes are uncommitted on `main` (`src/card/echarts-renderer.ts`, `src/card/timeline/now-marker.ts`, `src/card/timeline/index.ts`, `tests/unit/echarts-renderer.test.ts`, new `tests/unit/now-marker.test.ts`, plus this bug directory); commit when ready.
