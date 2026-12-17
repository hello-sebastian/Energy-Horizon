# Energy Horizon 1.4.0

![Release](https://img.shields.io/badge/version-1.4.0-informational?style=for-the-badge&color=%2300c29e)&ensp;
[![GitHub Repo stars](https://img.shields.io/github/stars/hello-sebastian/Energy-Horizon?style=for-the-badge&logo=github&label=Star%20this%20repo&color=gold&link=https%3A%2F%2Fgithub.com%2Fhello-sebastian%2FEnergy-Horizon)](https://github.com/hello-sebastian/Energy-Horizon)

## What's new – Highlights

### 1\. Zero Increment Is Now a Gap (New, On by Default)

A device that stops consuming kept reporting its cumulative value, so the chart drew a flat solid line with no visual signal that consumption had stopped. Those buckets now render as **gaps**: the solid line breaks, a dashed carrier holds the place without fill, and the tooltip still shows the zero. New key `zero_increment_as_gap` (**default `true`**; **Chart settings** → "Show zero increment as a gap"); `false` restores the old look. Data values are untouched.

### 2\. The Delta Line Tells the Truth Again (#87)

When the current window's data ended early — LTS gap, HA downtime, meter-reset week — the "TO THIS DAY" panel and the delta line read different references, and the delta line drew toward a point the panel never explained. Panel, delta segment, tooltip, and today's dot now derive from **one shared comparison moment** and agree by construction; empty buckets are filled with carry-forward (now at hourly grain too) and render distinctly per `connect_nulls`. The new `forecast_gap_handling` key (**Time windows → Forecast**) decides whether filled buckets count toward the forecast: `"zero"` (default) or `"ignore"`.

**Heads-up:** the corrected reads change displayed values for configs with stale LTS data — full migration note in the technical changelog below.

### 3\. Month Boundaries Follow the Card's Time Zone (#79)

Month slots were built in the browser's zone instead of the card's `time_zone` — shifted or spurious month ticks, and an off-by-one forecast denominator. They now build in the card's zone, exactly like day slots.

### 4\. The Card Stops Doing Redundant Work (#80)

Every unchanged `hass` tick re-ran the full series alignment and re-serialized the dataset. The renderer now returns early when nothing changed: **15.17 ms → 0.0026 ms** at the 5 000-point cap (~5 800×), with all outputs unchanged.

### 5\. Under the Hood

*   **Translation placeholders named precisely (#85):** `{{max}}` → `{{maxTimeWindows}}` / `{{maxSeriesPoints}}` across all five locales — rendered messages byte-identical.
*   **Deploy hygiene:** `npm run deploy` empties the target folder first — leftover HACS/Marketplace files can no longer shadow a fresh build.
*   **Repo cleanups (#81, #83):** a dead parameter removed, a misleading doc comment fixed. No behavioral change.

---

## Technical changelog

### Added

*   **`zero_increment_as_gap` — zero-increment buckets render as gaps:** a new optional key (default `true`) controlling how buckets with no real consumption increase — actual recorder rows reporting `change: 0`, e.g. an unplugged device whose cumulative stays frozen for months — are drawn. With the default, those buckets render as gaps: a dashed carrier line without area fill, the solid line breaks at them, and the tooltip keeps the zero value — regardless of the `connect_nulls` state (that key governs only true-null and carry-forward-filled slots). `zero_increment_as_gap: false` restores solid rendering of zeros (the previous look). Data values are unchanged — panels, summary, forecast, and the today anchor are untouched. Exposed in the visual editor under **Chart settings** as "Show zero increment as a gap".
*   **`forecast_gap_handling` — how filled data gaps count toward the forecast (#87):** a new optional key controlling whether carry-forward-filled buckets participate in the forecast computation. `"zero"` (default) counts each filled bucket as a completed bucket with zero consumption; `"ignore"` excludes filled buckets from the forecast computation. Invalid values fall back to `"zero"` (console note with `debug` on). Forecast-only scope — the chart, panels, and tooltip render filled buckets identically in both modes. Exposed in the visual editor under **Time windows → Forecast**, with a short explainer below the control. See [#87](https://github.com/hello-sebastian/Energy-Horizon/issues/87).

### Changed

*   **Migration note (#87):** the corrected reads change displayed values for configs with stale or skewed LTS data, regardless of the new key: in the reported configuration the panel's "TO THIS DAY" reference changes from 137.784 to the today-slot reference, and the delta flips from +24.351 (+17.67 %) to −13.191 (−7.5 %) — the delta chip color and the trend narrative flip with it. Users on the default `"zero"` also see forecast values change (filled buckets now count toward the forecast); `forecast_gap_handling: ignore` reproduces the pre-fix forecast exactly.
*   Internal: removed the dead `_merged` parameter from `buildChartTimeline()` — it never read it; the signature is now `(windows, timeZone)` and every call site is updated. No behavioral change (issue #81). See [#81](https://github.com/hello-sebastian/Energy-Horizon/issues/81).
*   Internal: rewrote the `findSuitableEntity` doc comment — it claimed the opposite of the implementation its tests pin. No code change (issue #83). See [#83](https://github.com/hello-sebastian/Energy-Horizon/issues/83).
*   Internal: named the overloaded `{{max}}` i18n placeholders precisely — `{{maxTimeWindows}}` (time-window count limit) and `{{maxSeriesPoints}}` (timeline-slot cap) — renamed in lockstep across the five locale dictionaries and their producers; rendered messages are byte-identical. Every dictionary gains a `_comments` translator-notes key, and `src/translations/CONTEXT.md` gains the placeholder reference table (issue #85). See [#85](https://github.com/hello-sebastian/Energy-Horizon/issues/85).
*   **`npm run deploy` empties the target folder before copying** (dev workflow): files left behind by HACS/marketplace installs could shadow the freshly built card, so the deploy script now clears `DEPLOY_PATH` (default `/config/www/community/Energy-Horizon/`) over SSH before `scp`. Point `DEPLOY_PATH` at the card's own folder — everything inside it is deleted.

### Fixed

*   **"TO THIS DAY" panel, delta segment, and tooltip now agree (#87):** the summary panel's "TO THIS DAY" reference was computed from the aligned window end, while the chart's delta segment and the tooltip read the today slot's reference value — when the current window's data ended before the window end (LTS gap, HA downtime, meter-reset week), the two reads diverged and the delta line appeared to jump away from the panel number it should explain. All surfaces — panel, delta segment, tooltip, and the today-slot dot — now derive from one shared comparison moment (min of now and window 0's end) through the same containment read, so they agree by construction for any preset or data shape. Two supporting behavior changes ship with the fix: (1) empty buckets in the current window — interior gaps and the region after the last real point — are filled with the last known cumulative value held flat (zero consumption) up to the comparison moment and tagged with a `filled` provenance; leading gaps stay empty (no invented first value) and the reference series is never filled — with a reference hole at the today slot the panel shows its placeholder and the delta segment is suppressed; (2) carry-forward now applies at hourly grain too (previously day/week/month only). See [#87](https://github.com/hello-sebastian/Energy-Horizon/issues/87).
*   **Chart: carry-forward-filled no-data buckets are now visually distinct from real data (#87):** open buckets without a consumption entry (holding the last known cumulative flat) previously rendered as a solid line with area fill — indistinguishable from real consumption days. They now render per `connect_nulls`: as a dashed line without area fill (on, the default) or as a gap (off); the solid line always breaks at those slots, and the tooltip always shows the carried value. Displayed data values are unchanged — panels, summary, forecast, and the #87 today anchor (dot, delta segment, forecast start) are untouched. See [#87](https://github.com/hello-sebastian/Energy-Horizon/issues/87).
*   **Chart updates skip redundant work when nothing changed (#80):** on a live Home Assistant install `hass` changes several times per second, and every unchanged tick used to re-run the series alignment, the carry-forward slot loop, and a full-dataset JSON serialization — O(n) per update just to discover nothing changed. `EChartsRenderer.update()` now returns early when the series/timeline identities, the config+theme value fingerprint, and the carry-forward "now"-slot key all match the previous update; the value-hash path stays as the fallback. Measured at the 5 000-point cap: 15.17 ms → 0.0026 ms per unchanged update (~5 800×). Rendering, data values, and all outputs are unchanged. See [#80](https://github.com/hello-sebastian/Energy-Horizon/issues/80).
*   **Month slots now build in the card's time zone, not the browser's (#79):** the month branches of `buildTimelineSlots()` and `advanceSlotStartMs()` used native `Date` math, so month ticks followed the browser's zone instead of the card's `time_zone` — spurious or shifted month labels, and an off-by-one forecast denominator when the two zones differ. Both branches now build month slots with Luxon in the card's zone, mirroring the day branch; regression tests pin the Warsaw-vs-UTC divergence under the `TZ=UTC` suite. See [#79](https://github.com/hello-sebastian/Energy-Horizon/issues/79).

### Documentation

*   README.advanced and the wiki's configuration page document the two new keys — `zero_increment_as_gap` (YAML key table, detail bullet, editor label mapping) and `forecast_gap_handling` — and the wiki gains a "zeros vs missing data" clarification; `connect_nulls` is now documented to cover carry-forward-filled buckets (issue #87).

---

## Learn More

**Full Changelog**: [1.3.1...1.4.0](https://github.com/hello-sebastian/Energy-Horizon/compare/1.3.1...1.4.0)