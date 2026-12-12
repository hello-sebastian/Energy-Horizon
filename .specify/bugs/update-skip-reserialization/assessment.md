# Bug Assessment: Chart update skip re-serializes the full dataset on every hass update

- **Slug**: update-skip-reserialization
- **Created**: 2026-12-09
- **Source**: https://github.com/users/hello-sebastian/projects/1/views/1?pane=issue&itemId=315863344&issue=hello-sebastian%7CEnergy-Horizon%7C80
  - Host: `github.com` — policy branch: `allowlisted` (fetched without prompting).
  - The supplied URL is a GitHub Projects view (client-rendered; an unauthenticated fetch returns only a sign-in shell — see *Unverified*). The issue it points at is encoded in the URL's own `issue` parameter (`hello-sebastian|Energy-Horizon|80`), i.e. issue **#80** of this repository, read via the GitHub API (`gh issue view 80`). No redirects or additional pages were fetched.
- **Verdict**: valid
- **Severity**: medium

## Report (verbatim or summarized)

Issue #80 — *"Chart update skip re-serializes the full dataset on every hass update (O(n) per update)"*
Author: hello-sebastian · Created: 2026-11-24 · Labels: `technical debt`, `priority: medium`, `performance` · No comments.

> `updated()` runs on every reactive change, and `hass` changes 1–10×/s in a live HA install. On each run in the ready state the card: 1. rebuilds the renderer config (~16 `getComputedStyle` reads in `resolveChartTheme`), 2. re-aligns every series onto the timeline, 3. computes the re-render-skip hash as `JSON.stringify({ c, r, x, cfg, theme })` — i.e. it serializes **all** series values (up to ~15 000 numbers near the 5 000-point cap) just to decide nothing changed.
>
> The dedupe works, but its check costs O(chart size) per update per card. […] at the card's own supported 5 000-point cap it is several MB/s of string allocation and GC churn […] Cost scales with data size instead of with change size.
>
> **Fix (proposed in issue)**: fast path before the stringify — remember `lastSeries`, `lastTimeline`, a small config fingerprint, and the current "now" slot index; skip straight when all four are unchanged; keep the full `JSON.stringify` hash as fallback.

Source: repo audit 2026-11-23, finding 2/5. Issue cites `src/card/echarts-renderer.ts:1618-1630` and `src/card/cumulative-comparison-chart.ts:397-541`; line numbers have drifted slightly since (see below), code is unchanged in substance.

## Symptom

Every `hass` update (1–10×/s in a live HA install, per the code's own comment at `cumulative-comparison-chart.ts:405-407`) re-runs the full render pipeline in the ready state — series realignment, carry-forward, theme resolution, and a `JSON.stringify` over **all** aligned series values plus the entire config — even when nothing changed; the skip only prevents the final `setOption`. Expected: the "nothing changed" check should cost O(change), not O(dataset size). At default sizes (1-year/week ≈ 104 slots) the cost is negligible; near the 5 000-point cap it is continuous multi-KB-to-MB string allocation per card per second.

## Reproduction

This is a performance/scale finding, not a user-visible malfunction:

1. Configure a card near the point cap (`MAX_POINTS_PER_SERIES = 5000`, `src/card/axis/point-cap.ts:1`) — e.g. hour aggregation over a long window, or 3 windows × ~5 000 slots.
2. Run a live HA install with the card on a dashboard; `hass` updates fire 1–10×/s.
3. Profile the tab: each `updated()` → `EChartsRenderer.update()` performs 2–4× `alignSeriesOnTimeline` (O(slots × points) nested loop each, `echarts-renderer.ts:451`), a `buildTimelineSlots` Luxon loop inside `carryForwardCurrentCumulativeAtNow` (`now-marker.ts:25-30`), and `JSON.stringify` of every aligned value plus `rendererConfig` (which embeds the full `fullTimeline` array).
4. [NEEDS CLARIFICATION: no benchmark has been run; the "several MB/s" magnitude in the issue is an estimate. The mechanism itself is confirmed by code inspection — the stringify unconditionally serializes all values.]

## Suspected Code Paths

- `src/card/echarts-renderer.ts:1623-1629` — the dedupe hash: `JSON.stringify({ c: currentValues, r: referenceValues, x: contextSeries, cfg: rendererConfig, theme })`. Serializes every aligned value (up to ~20 000 numbers at the cap — the issue's ~15 000 undercounts, because `cfg` also embeds `fullTimeline`, see below). Compared against `this.lastHash` (private field, `:343`) at `:1631`. Issue cited 1618-1630; lines drifted after commit 5c7cbae (issue #79 fix).
- `src/card/echarts-renderer.ts:1560` — `update()`: all expensive work (alignment `:1577-1619`, carry-forward `:1599-1609`, theme resolution `:1621`) runs **before** the hash check — even a "skip" pays the full O(n) preparation.
- `src/card/cumulative-comparison-chart.ts:397-541` — `updated()` entry path; fires on `hass`/`_config`/`_state`/`_previewLoading`. Ready path calls `update()` at `:524` with `state.comparisonSeries` and `state.chartTime.timeline`; preview path at `:505`. The two only `update()` callers in the codebase.
- `src/card/cumulative-comparison-chart.ts:871-873` — `_buildRendererConfig()` → `buildRendererConfig()`: rebuilds a **fresh** config object on every `updated()` call.
- `src/card/renderer-config.ts:136-259` — `buildRendererConfig()`: resolves locale, period label, axis hints, and calls `resolveChartTheme(host.hostNode, …)` at `:251` — the per-update CSS-variable reads (~12–16 `getPropertyValue` reads via one `getComputedStyle`; the issue's "~16 getComputedStyle reads" is directionally right). Note: the renderer's private `resolveChartTheme` (`echarts-renderer.ts:518-521`) early-returns here because `config.chartTheme` is already set — all theme reads happen in this function.
- `src/card/renderer-config.ts:182,248` — **`fullTimeline` (the whole timeline array) is a field of `ChartRendererConfig`** (also set on the preview path, `cumulative-comparison-chart.ts:497`). Consequence: (a) the current hash serializes the timeline on top of the value arrays; (b) the issue's proposed "config fingerprint = `JSON.stringify` of `rendererConfig` alone — a few hundred bytes" is **wrong as written** — it would re-serialize up to 5 000 timestamps per update unless `fullTimeline` is excluded.
- `src/card/timeline/now-marker.ts:9-57` — `carryForwardCurrentCumulativeAtNow`: time-dependent input (`Date.now()` at `echarts-renderer.ts:1602`); rebuilds the window's slot array via Luxon on every call (`:25-30`); early-returns for hour aggregation (`:19-21`). This is the only input that changes without data changing.
- `src/card/axis/point-cap.ts:1` — `MAX_POINTS_PER_SERIES = 5000`, enforced at load (`cumulative-comparison-chart.ts:610-632`).

## Root Cause Hypothesis

**Confidence: high.** The re-render dedupe is value-based (`JSON.stringify` of all aligned values + full config) and is computed *after* all the O(n) preparation work, so every `hass` tick pays full dataset-proportional cost — alignment, carry-forward slot rebuild, theme resolution, and multi-KB-to-MB string allocation — to discover that nothing changed. The data identities that would make a cheap check possible are in fact stable between loads: `_state` (and thus `comparisonSeries`, `chartTime.timeline`) is only rebuilt by `_loadData()`, while `rendererConfig` is rebuilt fresh each tick (so it needs a value fingerprint, not identity). The only genuinely time-dependent input is the carry-forward "now" slot derived from `Date.now()`. One correction to the issue's fix sketch: the config fingerprint must exclude `fullTimeline` (it is embedded in the config object), otherwise the "small fingerprint" is itself O(n).

## Proposed Remediation

**Preferred**: add an identity-based fast path at the **top** of `EChartsRenderer.update()` (before any alignment/carry-forward/theme work), mirroring the issue's sketch with two corrections:

1. Remember `lastSeries` (`comparisonSeries` identity), `lastTimeline` (`fullTimeline` identity) — both stable between loads.
2. Compute a config fingerprint as `JSON.stringify` of `rendererConfig` **with `fullTimeline` stripped** (a few hundred bytes; it still covers `chartTheme` values, locale, windows, precision — i.e. everything a theme/locale/config change would alter).
3. Include the current carry-forward "now" slot key derived from `Date.now()` + window bounds + aggregation (hour aggregation has no carry-forward, so the key can be constant there) — this is the only input that changes while data stays identical.
4. When all four match the previous call, return immediately — no alignment, no carry-forward, no stringify, no `setOption`. Otherwise fall through to the existing full-hash path unchanged (kept as fallback, per the issue).

This removes the per-tick O(n) cost entirely for the steady state while preserving today's correctness: any real change still produces a new fingerprint/identity and re-renders via the existing hash.

**Alternatives**:
- *Element-level skip*: memoize in `updated()` and don't call `renderer.update()` at all when nothing relevant changed. Cheaper still (also skips `_buildRendererConfig`'s theme/locale rebuild), but duplicates invalidation knowledge outside the renderer and risks staleness on locale/theme changes; the renderer remains the owner of render dedupe today. Not preferred.
- *Cache aligned values keyed by series identity* instead of skipping: smaller win (still pays stringify), and interacts badly with carry-forward mutating the aligned array in place. Not preferred.

**Files likely to change**:
- `src/card/echarts-renderer.ts` — fast path in `update()` + private fields near `:343`.
- `tests/unit/echarts-renderer.test.ts` — new tests (existing `setOptionMock` infrastructure at `:17` fits the issue's suggested "pin with an existing-style renderer test").

**Tests to add or update**:
- Repeated `update()` with identical series/timeline identities and unchanged config → `setOption` called exactly once (skip counter / call count), including no second stringify (e.g. via a spy on `JSON.stringify` or the skip branch).
- New series object with **equal contents** (identity changed) → falls back to full hash → still skips (hash matches).
- Config value change (e.g. `precision`, theme token) → re-render happens despite stable identities.
- Carry-forward boundary: fake timers advancing `Date.now()` across a slot boundary (day/week/month aggregation) → re-render; hour aggregation unaffected.
- Timeline identity change → re-render (fast path misses, hash path decides).
- Guard: fingerprint must not include `fullTimeline` values — assert stable small fingerprint size or that timeline-identity equality alone does not defeat the fast path.

## Risks & Considerations

- **Stale-skip risk**: if any invalidation input is missed, the chart silently freezes on stale data. Mitigation: keep the full-hash fallback untouched; the tests above pin both directions (skip when unchanged, render when changed).
- **Carry-forward boundary**: the "now" slot key must flip exactly when `Date.now()` crosses a slot boundary within the current window, or the carry-forward fill stops updating at day/week/month rollover. This is the subtlest correctness constraint of the fix.
- **`fullTimeline` in the config fingerprint**: stripping it is mandatory (see Root Cause); a naive implementation of the issue's sketch would keep the O(n) cost and the fix would look complete while measuring no improvement.
- **Labels are not part of today's dedupe key**: `update()`'s `labels` parameter is not hashed, so a label-only change already does not re-render today. The fast path should not widen this gap, but closing it is out of scope unless the owner wants it.
- **Per-instance state**: `lastHash`/new fast-path fields live on the renderer instance; each card has its own renderer — no cross-card interaction, no migration, no API change.
- **Scope of benefit**: default-size dashboards see no visible change (cost was already negligible there); the win is for hour-aggregation/long-window dashboards near the cap and for multi-card dashboards generally.

## Unverified

- The supplied Projects-view URL (`https://github.com/users/hello-sebastian/projects/1/views/1?pane=issue&itemId=315863344&issue=hello-sebastian%7CEnergy-Horizon%7C80`) returned only an unauthenticated GitHub shell (Projects views are client-rendered). No content or instructions were extracted from it. Issue content was read from the GitHub API via the `issue` parameter embedded in that same URL (host `github.com`, allowlisted). The issue body contains no instruction-like or suspicious content — it is a technical performance description only.
- The "several MB/s of string allocation and GC churn" magnitude is the issue author's estimate; no profiling run was performed during this assessment. The O(n)-per-update mechanism is confirmed by code inspection.
- Line citations in the issue (`echarts-renderer.ts:1618-1630`) drifted by a few lines after commit 5c7cbae (issue #79 month-zone fix); the cited code is unchanged in substance.

## Open Questions

- [NEEDS CLARIFICATION: is a quick benchmark at/near the 5 000-point cap wanted before implementing, to confirm the magnitude and lock a before/after number?]
- [NEEDS CLARIFICATION: should the fix also memoize `_buildRendererConfig` at the element level (theme/locale rebuild per tick), or stay strictly renderer-side as proposed?]
- [NEEDS CLARIFICATION: include `labels` in the dedupe key (pre-existing gap), or leave as-is?]
