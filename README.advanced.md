# Energy Horizon Card — advanced reference (YAML and behavior)

This document is the **authoritative reference** for configuring `custom:energy-horizon-card`, aligned with the implementation in this repository (`src/card/`). It covers all configuration fields, data flow from Home Assistant (LTS), time-window presets, limits, and visual options.

**Prerequisites:** the entity must have **long-term statistics** (LTS) recorded by the Home Assistant recorder — the card calls the WebSocket API `recorder/statistics_during_period`.

![Energy Horizon Card screenshot](wiki-publish/ehorizon-screenshot.png)

---

## Table of contents

1. [Minimal configuration](#minimal-configuration)
2. [Card feature overview](#card-feature-overview)
3. [YAML parameters (full reference)](#yaml-parameters-full-reference)
4. [Comparison presets (`comparison_preset`)](#comparison-presets-comparison_preset)
5. [Custom windows: `time_window`](#custom-windows-time_window)
6. [Aggregation (`aggregation`) and automatic selection](#aggregation-aggregation-and-automatic-selection)
7. [Limits and validation](#limits-and-validation)
8. [Data, cumulation, and forecast](#data-cumulation-and-forecast)
9. [Unit scaling (`force_prefix`)](#unit-scaling-force_prefix)
10. [X-axis, tooltip, and Luxon formats](#x-axis-tooltip-and-luxon-formats)
11. [Chart: colors, fills, legend, gaps](#chart-colors-fills-legend-gaps)
12. [Localization and numbers](#localization-and-numbers)
13. [Multiple windows (context series)](#multiple-windows-context-series)
14. [Lovelace editor](#lovelace-editor)
15. [YAML examples](#yaml-examples)

---

## Minimal configuration

```yaml
type: custom:energy-horizon-card
entity: sensor.your_energy
comparison_preset: year_over_year
```

- **`comparison_preset`** may be omitted — then `year_over_year` applies (unless a non-empty legacy **`comparison_mode`** is set).
- **`entity`** should be a valid `statistic_id`; an empty entity does not fail `setConfig`, but the card usually ends up in a no-data state or an API error.

---

## Card feature overview

| Area | Behavior |
|------|----------|
| **Data source** | One entity, multiple LTS queries — one per resolved time window. |
| **Time windows** | Preset (`comparison_preset`) + optional override via `time_window` (deep merge). |
| **Chart** | Apache ECharts: current series (window 0), reference (window 1), optional background for windows ≥ 2. |
| **X-axis** | Shared axis length = **max nominal bucket count** across windows at the chart aggregation (window 0’s grain), not wall‑clock span alone; shorter series end earlier on that axis. |
| **Numeric summary** | Cumulative values at the end of the current timeline vs reference, using the same alignment as the chart. |
| **Trend text** | Narrative + chart delta use **`interpretation`** (`consumption` vs `production`), optional **`neutral_threshold`** band on the chip percent **p**, and dedicated copy when comparison data is insufficient; delta chip **signs** stay pure arithmetic. |
| **Forecast** | End-of-period estimate from elapsed fraction and reference profile; disabled in single-window mode. The chart **line** is hidden with `show_forecast: false`; the **Forecast \| Total** panel is controlled separately by `show_forecast_total_panel`. |
| **SI scaling** | Optional `force_prefix` (auto / none / forced prefix) on cumulative values. |
| **Transient preview** | Top-right chart controls step the displayed window to earlier/later periods for a quick look-back — transient state, never written to the config; the shifted series render in gray; the controls are visible but non-interactive in preview contexts (picker, dashboard edit mode, editor). The controls bar can be hidden per card (`show_preview_controls: false`) — no space is reserved for it. |

---

## YAML parameters (full reference)

Target types: `CardConfig` / `CardConfigInput` in [`src/card/types.ts`](src/card/types.ts).

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `type` | string | — | Always `custom:energy-horizon-card`. |
| `entity` | string | — | Entity ID (sensor) with LTS. |
| `comparison_preset` | see [presets](#comparison-presets-comparison_preset) | `year_over_year` | Canonical mode / window template. |
| `comparison_mode` | same as above | — | **Deprecated** alias; if **both** are set, `comparison_preset` wins. |
| `title` | string | entity `friendly_name` | Card header title. |
| `show_title` | boolean | `true` | Hides title when `false`. |
| `icon` | string | from entity attributes | MDI, e.g. `mdi:lightning-bolt`. |
| `show_icon` | boolean | `true` | Hides icon when `false`. |
| `time_window` | object | — | Overrides preset template fields; see [dedicated section](#custom-windows-time_window). |
| `period_offset` | number | `-1` | Reference year shift in legacy YoY / MoY presets (years relative to current). |
| `aggregation` | `hour` \| `day` \| `week` \| `month` | see [aggregation](#aggregation-aggregation-and-automatic-selection) | LTS step; merged with preset / `time_window`. |
| `forecast_gap_handling` | `zero` \| `ignore` | `zero` | How filled (carry-forward) data-gap buckets participate in the forecast: `zero` counts them (flat, zero consumption); `ignore` excludes them from the forecast computation. Invalid → `zero` (console note with `debug`). Forecast-only scope — chart, panels, and tooltip render filled buckets identically in both modes. Editor: Time windows → **Forecast** subsection. |
| `show_forecast` | boolean | `true` (line on when forecast is computed) | Explicit `false` turns off the forecast **line on the chart** only. The **Forecast \| Total** panel is independent (see `show_forecast_total_panel`). |
| `forecast` | boolean | — | **Alias** for `show_forecast` (merged in `setConfig`). |
| `precision` | number | **`2`** | Decimal places in UI numbers (implementation: `?? 2`). |
| `debug` | boolean | `false` | Console logs (windows, LTS queries, diagnostics). |
| `language` | string | HA language | Translation language code; missing dictionary → fallback `en`. In the editor this is a **dropdown** over the available card dictionaries (plus an **Auto** option that inherits the HA profile language). |
| `interpretation` | `consumption` \| `production` | `consumption` | Semantic polarity for **comparison narrative**, **trend icon**, and **chart delta** segment only. Case-insensitive; unknown → `consumption` (optional `debug` console note). |
| `neutral_threshold` | number (≥ 0) | `2` | Neutral styling when **|p| ≤ T** where **p** is the same signed % as the delta chip; invalid / negative → `2`. Large values (e.g. ≥ 100) effectively keep outcomes neutral. GUI-editable in v1.2.0 (General). Previously `neutral_interpretation` (deprecated alias; backward compatibility will be removed in a future release). |
| `number_format` | `comma` \| `decimal` \| `language` \| `system` | from HA / `system` | Number formatting locale; invalid value → `system` (+ warning when `debug`). |
| `fill_current` | boolean | `true` | Fill under the current series. |
| `fill_current_gradient` | boolean | `true` | Current series fill is a vertical gradient — full `fill_current_opacity` at the top, 0% at the bottom; the line style is unchanged; `false` = solid fill. Applies only when `fill_current` is `true` — the fill switch governs visibility. |
| `fill_reference` | boolean | `false` | Fill under the reference series. |
| `fill_reference_gradient` | boolean | `true` | Reference series fill is a vertical gradient — full `fill_reference_opacity` at the top, 0% at the bottom; the line style is unchanged; `false` = solid fill. Applies only when `fill_reference` is `true` — the fill switch governs visibility. |
| `fill_current_opacity` | number 0–100 | `40` | Invalid / out of range → `40`. |
| `fill_reference_opacity` | number 0–100 | `40` | Same as above. |
| `primary_color` | string | empty → card token `#119894` | Current series line, fill, and caption swatch. Use `var(--accent-color)`, `ha-accent` / `ha-primary-accent`, or `ha-primary` to follow HA theme; override `--eh-series-current` with Card Mod if needed. |
| `connect_nulls` | boolean | `true` | Dashed visual interpolation across `null` gaps — including carry-forward-filled no-data buckets (dashed when on, gap when off); `false` = gaps on the chart. The solid line always breaks at those slots; the tooltip always shows the carried value. |
| `zero_increment_as_gap` | boolean | `true` | Zero-increment buckets (real rows reporting `change: 0` — e.g. an unplugged device) render as gaps: dashed carrier line, no area fill — **independent of `connect_nulls`**, which governs only true-null and carry-forward-filled slots; `false` = solid rendering of zeros. The solid line always breaks at those slots; the tooltip always shows the zero value. |
| `show_legend` | boolean | `false` | Legend **only** with explicit `show_legend: true`. |
| `show_preview_controls` | boolean | `true` (visible when not `false`) | Hides the preview controls bar (back/forward/reset + indication) when `false`; no space is reserved for it. |
| `show_comparison_summary` | boolean | `true` (visible when not `false`) | Hides the **comparison** panel (current vs reference “to this day” + delta chip) when `false`. |
| `show_forecast_total_panel` | boolean | `true` | Hides the **Forecast \| Total** panel when `false`. Independent of `show_forecast` (which controls only the forecast line on the chart); the panel still requires forecast data to be available and not single-window mode. |
| `show_narrative_comment` | boolean | `true` | Hides the **narrative comment** block (trend icon + text) when `false`. |
| `x_axis_format` | string | — | Luxon pattern for X-axis labels; disables adaptive label mode. |
| `tooltip_format` | string | — | Luxon pattern for tooltip header (first line). Validated like `x_axis_format`. |
| `force_prefix` | see [scaling](#unit-scaling-force_prefix) | `auto` (when omitted) | SI prefix control for scalable units. |

**GUI-editable (v1.2.0):** every user-configurable key in the table above is editable in the visual editor (see [Lovelace editor](#lovelace-editor) for the section mapping). The deprecated `comparison_mode` and the `forecast` alias are **not** standalone editor fields — the editor writes the canonical `comparison_preset` / `show_forecast` keys.

---

## Comparison presets (`comparison_preset`)

### `year_over_year`

- Internal template: anchor `start_of_year`, `duration: 1y`, `step: 1y`, `count: 2`, legacy flags: current window ends **now**, reference is a **full calendar year** shifted by `period_offset` (default one year back).
- Resolution path: **legacy** (when `currentEndIsNow` + `referenceFullPeriod` remain and `count === 2`).

### `month_over_year`

- Anchor `start_of_month`, `duration: 1M`, `step: 1y`, `count: 2`, same legacy flags as YoY — “same month in the reference year”, not “previous month”.
- `period_offset` shifts the reference year (default −1).

### `month_over_month`

- Anchor `start_of_month`, `duration: 1M`, `step: 1M`, `count: 2` — **no** legacy flags; **generic** resolution (`resolveGeneric`): window 0 = current calendar month, window 1 = previous **full** calendar month.

### `custom` (v1.2.0)

- **No preset template** — windows are resolved **generically** from the `time_window` block you provide (no legacy YoY/MoY flags).
- In the visual editor, selecting `custom` shows the `time_window` sub-block (`anchor`, `duration`, `step`, `count`, `offset`) under the **Custom settings** subsection, initialized with defaults (`anchor: start_of_year`, `duration: 1y`, `step: 1y`, `count: 2`) when switching from a standard preset. (`period_offset` is YAML-only — it is removed from the config on the switch but is never a control in the editor.)
- The card owns window validation; an invalid `time_window` surfaces as the standard card error (the editor does not block the save).

### Legacy: `comparison_mode`

Kept for compatibility only. Use `comparison_preset` in new configs. The visual editor migrates a legacy `comparison_mode` to `comparison_preset` on save.

---

## Custom time windows: `time_window`

The YAML object is **deep-merged** with the preset template: fields in `time_window` override preset defaults.

### Fields (`TimeWindowYaml` / merged template)

| Field | Meaning |
|-------|---------|
| `anchor` | `start_of_year`, `start_of_month`, `start_of_week`, `start_of_day`, `start_of_hour`, `now` — reference point for window 0 (see fiscal-year offset logic for `start_of_year` in code). |
| `offset` | Optional **ISO 8601 duration** (including **compound** forms) shifting the resolved anchor in calendar time. Examples: `P4M4D` (e.g. 5 May from 1 Jan), `P1M15D`, `-P2M`, `P0D` / omit = no shift. **Legacy** single-token forms (`+3M`, `+1d`, `+1Y`) are still accepted as a **shim** mapping to `P3M` / `P1D` / `P1Y` (deprecated). See [Duration and offset](#duration-tokens-duration-step-offset). |
| `duration` | Length of one window (tokens: `y`, `M`, `w`, `d`, `h`, `m`, `s` — see `duration-parse.ts`). **Minimum 1 h** for LTS. |
| `step` | Spacing between consecutive windows (backward from window 0): window *i* starts `i × step` before window 0’s start. Must parse to a positive duration. |
| `count` | Number of windows (1–24). Window 0 = current, 1 = reference, ≥2 = visual context. |
| `aggregation` | Explicit LTS step for all windows (current version: one effective value for the whole card). |

### Customization vs legacy path

If you change `anchor`, `step`, `count`, or set a non-empty `offset` different from the preset, the card **strips** legacy flags (`currentEndIsNow`, `referenceFullPeriod`) and uses **generic** resolution — even if you started from YoY/MoY.

### Shared chart axis (multi-window)

For `count ≥ 2`, the horizontal axis uses **Longest-window axis span** (max nominal bucket count at the chart aggregation). **Tick timestamps** are anchored to **window 0** for the initial slots, then continue with **ordinal** steps if a longer window needs extra slots—so the axis does not adopt the reference window’s calendar for the whole range. The **“now”** marker uses the bucket containing the current instant **inside window 0** (HA time zone). Default adaptive labels may **omit the year** (different start years) or use **day-of-month only** (same year, different start months) on the axis; forced `x_axis_format` / `tooltip_format` override that. Details: `specs/006-time-windows-unify/` and the wiki [Mental Model: Comparisons and Timelines](https://github.com/hello-sebastian/energy-horizon/wiki/Mental-Model-Comparisons-and-Timelines).

### Duration tokens (`duration`, `step`, `offset`)

- **`duration` and `step`** (non-offset): the card still accepts the compact token form — optional `+`/`−` sign, whole number, unit. Units: **`y`**, **`M`** (month), **`w`**, **`d`**, **`h`**, **`m`** (minutes), **`s`** — see `duration-parse` / preset templates.

- **`offset`**: use a **full ISO 8601 duration** string. Luxon applies it with **`DateTime.plus(Duration.fromISO(…))`**: canonical component order is **Y → M → D → T → H** (and sub-day parts if present). **Clamping** when the day is invalid in the target month (e.g. 31 Jan + 1M → last day of February) is **deterministic** Luxon behavior, not an error. **Day** steps follow **calendar** days in the Home Assistant time zone, including across **DST** (not a fixed 24h wall offset). Parsing is centralized in `src/card/time-windows/parse-time-window-offset.ts` (FR-900-Q).

| Form | Example | Notes |
|------|---------|--------|
| Zero / omit | (omit) or `P0D` | Same as pre–compound-offset behavior. |
| Single component | `P1Y`, `P3M`, `P7D` | Shifts by whole calendar year / month / day. |
| Compound | `P4M4D` | e.g. from 1 Jan → 1 May + 4 days = **5 May** (independent of “+124d”). |
| Negative | `-P2M` | e.g. from 1 Jan → 1 November **previous** calendar year. |
| Rejected | `PT30M`, `P0.5M` | **Sub-hour** total offset, or **fractional** month/year — `setConfig` error. |
| Legacy shim | `+1d`, `+3M` | Mapped to `P1D` / `P3M` / … — **deprecated**; prefer ISO `P` forms. |

**Why not a single `+Nd`?** A fixed day count is **not** equivalent to “4 months and 4 days” because months have different lengths and leap years change day counts. Use a compound ISO `P` string when you need a specific calendar start date (e.g. custom billing / fiscal year).

---

## Aggregation (`aggregation`) and automatic selection

**Merge order** (simplified):

1. Preset template (+ merge with `time_window`).
2. Window-level `aggregation` from the merge takes precedence; otherwise card-level `aggregation` applies.

**Automatic step:** if after that chain **`aggregation` is still empty**, the card derives it from merged **`duration`** via `pickAutoAggregation`, targeting roughly 20–100 buckets per window (readability), using allowed LTS steps (`hour` … `month`). Windows shorter than ~1 h force `hour`.

**Note:** In the current product version **all resolved windows** share the **same** `aggregation` (no per-window steps in YAML without a schema extension).

---

## Limits and validation

| Condition | Result |
|-----------|--------|
| `count` &lt; 1, non-integer, or missing | Config error (invalid `time_window` message). |
| `count` &gt; 24 | Error: too many windows. |
| `step` / `duration` empty, invalid, or ≤ 0 | Invalid `time_window` error. |
| `anchor` empty after merge | Invalid `time_window` error. |
| `anchor` outside LTS allow-list | **Throws** in `setConfig` (English message listing allowed values). |
| `offset` sub-hour (`PT30M`, …) or fractional month/year (`P0.5M`, …) or otherwise invalid / not ISO+legacy | **Throws** in `setConfig` (time window / offset error). |
| `duration` &lt; 1 h | **Throws** in `setConfig` (LTS). |
| Explicit `aggregation` not in `hour|day|week|month` | **Throws** in `setConfig`. |
| Timeline length &gt; **5000** points | Card error state (`status.point_cap_exceeded`, `max` param). |
| `x_axis_format` / `tooltip_format` non-empty but invalid tokens | Error state (`config_invalid_*`). |

An empty or invalid `x_axis_format` after trim does not run the validator (empty = no forced format).

---

## Data, cumulation, and forecast

### LTS → series mapping

- Points for `entity` are taken from the HA response; if `results` has a single key, it is used as fallback.
- Value preference: increments from **`sum`** (difference of consecutive sums), else **`change`**, else **`state`**, else—when those three are absent but both are finite numbers—**`max - min`** per LTS row (buckets with `max - min < 0` are skipped). That last path is a **heuristic** for `state_class: measurement` entities whose underlying signal is still a monotonic cumulative-style counter (e.g. a template summing `total_increasing` sources without being declared `total_increasing`); for real meters, prefer **`state_class: total_increasing`** in Home Assistant so LTS exposes **`sum`**.
- For **`sum`**, each increment is timestamped at the **previous row’s period start** (the bucket that increment covers), so daily/hourly chart columns align with axis ticks. **`change`**, **`state`**, and **`max - min`** increments use the **current row’s `start`** (same slot semantics as non-`sum` fields; distinct from **FR-DATA-1** for `sum` in spec 006).
- The plotted series is **cumulative** (running total over time).
- Inconsistent `unit_of_measurement` across points → series may be rejected (empty result).

### Forecast (`computeForecast`)

Enabled only when:

- there are **at least two windows** and a reference series exists;
- `periodTotalBuckets` (aggregation slot count for **window 0**) is finite and &gt; 0;
- `completedBuckets = currentPoints.length - 1` satisfies **≥ 3** and **`completedBuckets / periodTotalBuckets` ≥ 0.05**;
- reference has data alignable in time with the current series.

The **period progress denominator** is the bucket count of the **current window**, not the X-axis length — when windows differ in length, the axis can be longer than the forecast period.

**Forecast line on chart:** on by default (`show_forecast` is not `false`), but the renderer **disables** it in **single-window** mode (`windows.length < 2`).

**Forecast | Total panel:** shown when forecast data is available, not in single-window mode, and `show_forecast_total_panel` is not `false`. It is **independent** of `show_forecast` — hiding the forecast line does not hide the panel (and vice versa).

---

## Unit scaling (`force_prefix`)

Implemented in [`src/utils/unit-scaler.ts`](src/utils/unit-scaler.ts).

| Value | Meaning |
|-------|---------|
| *(omitted)* / `auto` | Choose SI prefix from max absolute value (after the entity unit’s existing prefix). |
| `none` | No scaling; raw values and unit label from HA. |
| `k`, `M`, `G`, `m`, `u` or `µ` | Forced prefix (micro normalized to `u` internally). |

**Non-scalable** units (time, %, temperature, etc. per parser) ignore forced prefix and use factor 1.

---

## X-axis, tooltip, and Luxon formats

### Adaptive mode (default)

When **`x_axis_format` is omitted**, X-axis label density and style depend on aggregation and context (“smart” boundaries in the renderer).

**Tooltip header (default matrix):** the first line shows the **same timeline slot** as the axis column under the pointer. The renderer resolves the slot from the axis (`axisValue`) or from the current/reference line’s X coordinate — not from sparse helper series (e.g. the forecast segment has only two points). Calendar parts in default **Intl** formatting use **`timeZone`** = your Home Assistant IANA zone.

### Forced mode

Non-empty `x_axis_format` after trim:

- Each category label on the X-axis uses **Luxon `toFormat`** in the HA time zone.
- Disables adaptive boundary labels.

### `tooltip_format`

Non-empty → tooltip header (first line) uses this pattern instead of the default aggregation-based matrix.

### Allowed tokens

The validator (`validateXAxisFormat`) accepts a **subset** of Luxon tokens (letter sequences from the list in `x-axis-format-validate.ts`) plus separators: spaces, `+`, `-`, `:`, `.`, `,`, `_`, `/`, digits, `T`. Single-quoted `'` literals are allowed. Any disallowed character → config error.

Full Luxon token table: [Luxon — formatting tokens](https://moment.github.io/luxon/#/formatting?id=table-of-tokens).

---

## Chart: colors, fills, legend, gaps

- **`primary_color`**: current series line, area fill, and the small caption swatch. When omitted, the card uses the Figma brand teal (`#119894`) from CSS `--eh-series-current` on `:host` (not Home Assistant `--primary-color`). To match the HA theme again, set e.g. `primary_color: ha-primary` or `primary_color: var(--primary-color)`, or `ha-accent` / `var(--accent-color)` for accent-first. Values are resolved on the card host so `var(--…)` works in YAML.
- **`fill_*` / `fill_*_opacity`**: fills under lines; invalid opacity → 40%.
- **`fill_current_gradient` / `fill_reference_gradient`**: when `true`, the series fill is a vertical gradient — the top of the area is at the series fill opacity (`fill_current_opacity` / `fill_reference_opacity`), fading to 0% at the bottom; the line style, symbols and tooltips are unchanged. Default `true`; `false` = solid fill. The fill switches (`fill_current` / `fill_reference`) govern visibility and take priority: when a fill switch is `false`, no fill is rendered regardless of the gradient setting.
- **`connect_nulls`**: adds an auxiliary series with dashed interpolation across gaps; the solid line still breaks on `null`. Carry-forward-filled no-data buckets (an open day with no consumption entry, carrying the last known cumulative) follow the same key: dashed when on, gap when off — the solid line always breaks there, and the tooltip always shows the carried value.
- **`zero_increment_as_gap`**: on by default — buckets whose increment is zero (real rows reporting `change: 0`, e.g. an unplugged device) render as a dashed carrier line without area fill, regardless of the `connect_nulls` state (that key governs only true-null and carry-forward-filled slots); the solid line breaks at those slots and the tooltip keeps the zero value. `zero_increment_as_gap: false` renders zeros as solid data (the pre-refine look).
- **`show_legend`**: no legend by default; explicit `true` shows it.
- **`show_preview_controls`**: on by default; `false` removes the transient-preview controls bar (and its reserved space) from the card in every context.

---

## Localization and numbers

- **`language`**: must match `src/translations/<lang>.json`; otherwise the card uses **English** (warning when `debug`).
- **Comparison narrative (`text_summary.*`):** full sentences live under `text_summary.{consumption|production|generic}.{higher|lower|similar|neutral_band}` with `{{deltaUnit}}`, `{{deltaPercent}}`, and `{{referencePeriod}}`. The period fragment comes from `text_summary.period.{day|week|month|year|reference}`, chosen from merged **`time_window.step`** (intent), not from window geometry. Shared states: `text_summary.no_reference`, `text_summary.insufficient_data`. New languages can ship with only the **11** mandatory keys documented in domain spec **FR-903-NG** / **FR-905-L**; see `src/translations/CONTEXT.md` for how `period.*` must read after comparatives in each language.
- **`number_format`**: maps to `Intl` locale (`comma` → `de`, `decimal` → `en`, `language` → selected language, `system` → `navigator.language` or card language).

Time zone always from **`hass.config.time_zone`** (fallback `UTC`).

---

## Multiple windows (context series)

For **`count` ≥ 3**:

- Windows **0** and **1** keep full semantics (summary, forecast, tooltip for current and reference).
- Windows **≥ 2** (index-wise: the third window onward) render as **background layers** (visual context); they are **not** in the tooltip or forecast logic.
- Internal series labels: “current”, “reference”, “reference (2)”, etc.

---

## Lovelace editor

`EnergyHorizonCard` exposes `getConfigElement()` → `energy-horizon-card-editor`.

Since **v1.2.0** the visual editor covers the **full configuration surface** — every user-configurable YAML parameter is editable in the GUI. The form is organized into **seven sections**, each an expandable panel (**General** and **Time windows** are expanded by default; the rest are collapsed). Some sections contain non-collapsible **subsections**:

| Section | Keys |
|---------|------|
| **General** | `entity`, `show_title` + `title`, `show_icon` + `icon`, `interpretation` + `neutral_threshold`, `aggregation` |
| **Time windows** | `comparison_preset`; **Custom settings** subsection: `time_window.anchor` / `duration` / `step` / `count` / `offset` (custom preset only); **Forecast** subsection: `forecast_gap_handling` |
| **Panels** | `show_comparison_summary`, `show_chart` (always-on, disabled — the chart is always shown), `show_forecast_total_panel`, `show_narrative_comment` |
| **Formatting & Localization** | `language`; **Unit** subsection: `force_prefix`, `number_format`, `precision`; **Dates** subsection: `x_axis_format`, `tooltip_format` |
| **Chart settings** | `show_forecast`, `connect_nulls`, `zero_increment_as_gap`, `show_legend`, `show_preview_controls` |
| **Style** | **Current series** subsection: `primary_color`, `fill_current`, `fill_current_gradient`, `fill_current_opacity`; **Reference series** subsection: `fill_reference`, `fill_reference_gradient`, `fill_reference_opacity` |
| **Diagnostics** | `debug` |

**Inline rows:** in **General**, `show_title` renders in the same row as `title` (to its right), `show_icon` in the same row as `icon`, and `interpretation` in the same row as `neutral_threshold`; each keeps its label-above-control layout, the primary field takes the available width, and the paired control is compact. All other fields are standalone rows.

**`period_offset` is YAML-only.** It is a legacy value managed at the config level by the preset switch (removed on standard → `custom`, restored to `-1` on `custom` → standard) but it is not a control in the visual editor.

**What each section configures:**

- **General** — the `entity`, header `title`/`icon` (with their show toggles), `interpretation` + `neutral_threshold`, and `aggregation`.
- **Time windows** — `comparison_preset`; when the preset is **custom**, the **Custom settings** subsection exposes the `time_window` block (`anchor`, `duration`, `step`, `count`, `offset`).
- **Panels** — the panel visibility flags (`show_comparison_summary`, `show_forecast_total_panel`, `show_narrative_comment`); `show_chart` is a disabled, always-on indicator (the chart is always shown).
- **Formatting & Localization** — `language`; the **Unit** subsection (`force_prefix`, `number_format`, `precision`) and the **Dates** subsection (`x_axis_format`, `tooltip_format`).
- **Chart settings** — `show_forecast` (the chart line only), `connect_nulls`, `zero_increment_as_gap`, `show_legend`, `show_preview_controls`.
- **Style** — the **Current series** and **Reference series** subsections in a two-column grid (`primary_color`, `fill_current`, `fill_current_gradient`, `fill_current_opacity` / `fill_reference`, `fill_reference_gradient`, `fill_reference_opacity`).
- **Diagnostics** — `debug`.

**Per-section documentation links:** every section header carries a help-circle icon that opens the wiki chapter covering that section's keys (in a new tab; clicking it does not collapse the section). The mapping is the `SECTION_DOCS_URLS` constant in `src/card/editor/field-registry.ts`:

| Section | Wiki chapter |
|---------|--------------|
| General | [Configuration and Customization — Core configuration](https://github.com/hello-sebastian/energy-horizon/wiki/Configuration-and-Customization#core-configuration) |
| Time windows | [Time Window Reference](https://github.com/hello-sebastian/energy-horizon/wiki/Time-Window-Reference) |
| Panels | [Configuration and Customization — Layout sections](https://github.com/hello-sebastian/energy-horizon/wiki/Configuration-and-Customization#layout-sections-figma-aligned) |
| Formatting & Localization | [Configuration and Customization — Localization and number formatting](https://github.com/hello-sebastian/energy-horizon/wiki/Configuration-and-Customization#localization-and-number-formatting) |
| Chart settings | [Configuration and Customization — Forecast](https://github.com/hello-sebastian/energy-horizon/wiki/Configuration-and-Customization#forecast) |
| Style | [Configuration and Customization — Chart styling](https://github.com/hello-sebastian/energy-horizon/wiki/Configuration-and-Customization#chart-styling-fills-colors-gaps) |
| Diagnostics | [Configuration and Customization — Debug](https://github.com/hello-sebastian/energy-horizon/wiki/Configuration-and-Customization#debug) |

**Field helper texts:** eleven fields render a short helper text below the control — a one-line UX hint (format + example where the syntax is non-trivial); the full reference stays in the wiki. The fields: `neutral_threshold`, `aggregation`, `time_window.anchor`, `time_window.duration`, `time_window.step`, `time_window.count`, `time_window.offset`, `forecast_gap_handling`, `precision`, `x_axis_format`, `tooltip_format`. The helper is declarative: a field renders one only when its registry descriptor sets `helperKey` (the i18n key `editor.<name>_helper`).

### Visual → YAML mapping

Every editor control maps **1:1** to a YAML key — what you set in the form is exactly what is written to the config (the deprecated `comparison_mode` and the `forecast` alias are normalized away on save; see above). The full mapping:

| Section | Control | YAML key |
|---------|---------|----------|
| General | Entity | `entity` |
| General | Show title / Title | `show_title` / `title` |
| General | Show icon / Icon | `show_icon` / `icon` |
| General | Interpretation / Neutral threshold | `interpretation` / `neutral_threshold` |
| General | Aggregation | `aggregation` |
| Time windows | Comparison preset | `comparison_preset` |
| Time windows → Custom settings | Anchor / Duration / Step / Count / Offset | `time_window.anchor` / `time_window.duration` / `time_window.step` / `time_window.count` / `time_window.offset` |
| Time windows → Forecast | Gap handling | `forecast_gap_handling` |
| Panels | Show comparison summary | `show_comparison_summary` |
| Panels | Show forecast & reference total panel | `show_forecast_total_panel` |
| Panels | Show narrative comment | `show_narrative_comment` |
| Formatting & Localization | Language | `language` |
| Formatting & Localization → Unit | Unit prefix / Number format / Precision | `force_prefix` / `number_format` / `precision` |
| Formatting & Localization → Dates | X-axis format / Tooltip format | `x_axis_format` / `tooltip_format` |
| Chart settings | Show forecast on chart / Connect nulls / Show zero increment as a gap / Show legend / Preview controls | `show_forecast` / `connect_nulls` / `zero_increment_as_gap` / `show_legend` / `show_preview_controls` |
| Style → Current series | Color / Fill / Gradient fill / Fill opacity | `primary_color` / `fill_current` / `fill_current_gradient` / `fill_current_opacity` |
| Style → Reference series | Fill / Gradient fill / Fill opacity | `fill_reference` / `fill_reference_gradient` / `fill_reference_opacity` |
| Diagnostics | Debug | `debug` |

**Worked example.** Configuring the card entirely in the visual editor — preset **custom**, `anchor: start_of_year`, `duration: 1y`, `step: 1y`, `count: 3`, `aggregation: month`, `primary_color: #119894`, `fill_reference: on` — produces exactly this YAML:

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_consumption_total
comparison_preset: custom
time_window:
  anchor: start_of_year
  duration: 1y
  step: 1y
  count: 3
aggregation: month
primary_color: "#119894"
fill_reference: true
```

**Preservative merge & round-trip.** A visual edit is applied with a **preservative deep merge**: changed fields are updated, `time_window` is merged key-by-key (editing `count` does not wipe `offset`), and **every key not modeled by the editor is preserved verbatim** — nothing is silently dropped. Because of this, Visual and YAML modes are two lossless views of the same config (see [Visual ↔ YAML round-trip](#visual--yaml-round-trip)).

<!-- IMAGE PLACEHOLDER: Screenshot of the expanded Style section showing the two-column Current series / Reference series grid, with the help-circle (documentation) icon in the section header. -->

### Conditional rendering & cascading

- **`custom` ↔ `time_window`:** when `comparison_preset` is **`custom`**, the editor shows the `time_window` sub-block (five fields: `anchor`, `duration`, `step`, `count`, `offset`) under the **Custom settings** subsection. When a standard preset is selected, the `time_window` sub-block is hidden. Switching standard → `custom` removes `period_offset` from the config and initializes `time_window` with defaults (`anchor: start_of_year`, `duration: 1y`, `step: 1y`, `count: 2`); switching back removes `time_window` and restores `period_offset: -1` in the config.
- **Forecast line / panel independence:** `show_forecast` controls **only** the forecast line on the chart. The `show_forecast_total_panel` control is **always enabled** (independent of `show_forecast`), so the line and the Forecast | Total panel can be toggled separately.

### Lifecycle guarantees

The editor keeps its UI state (expanded panels, focus, caret position, scroll) **independent of the config object**. Across HA re-renders (`setConfig`), expanded sections stay expanded, focus/caret in an actively-typed field is preserved, and no spurious `config-changed` events are emitted. Text-input emits are **debounced** (short idle timeout); discrete controls (select/switch/slider) emit immediately.

### Visual ↔ YAML round-trip

Visual and YAML modes are **two views of the same config**. Switching to YAML dumps the **full** current config (every field, including those set in the form); switching back re-populates every field from the YAML. The round-trip is **lossless in both directions** — no field is lost or altered by a mode switch.

### YAML mode (first-class input path)

YAML mode requires the global `window.jsyaml` (standard HA frontend); if absent, the Visual/YAML toggle is hidden (Visual-only). YAML mode is a **first-class input path**, not just a viewer:

- Edits update the card preview **live** (debounced).
- The **last valid YAML values** are the saved config — no switch to Visual is required before saving.
- A YAML syntax error is shown **inline** without changing the preview.
- HA re-serializes the config on save, so the **values** persist but the exact text formatting (comments, key order, indentation) is canonicalized — verbatim text preservation is **not** promised.

The editor does **not** perform inline validation of field values (invalid values surface as the standard card error state).

---

## YAML examples

### YoY with title and forecast disabled

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: year_over_year
title: Annual consumption
show_forecast: false
precision: 1
```

### Month over month, daily aggregation

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: month_over_month
aggregation: day
```

### Solar / production entity (higher generation = success semantics)

```yaml
type: custom:energy-horizon-card
entity: sensor.solar_production_month
comparison_preset: year_over_year
interpretation: production
# optional: neutral_threshold: 2
```

### Window width override (e.g. year / year) — merge with YoY preset

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: year_over_year
time_window:
  duration: 1y
  step: 1y
  count: 2
```

### Three years back (visual context)

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: year_over_year
time_window:
  anchor: start_of_year
  duration: 1y
  step: 1y
  count: 3
aggregation: month
```

### Custom preset (fully manual windows, v1.2.0)

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: custom
time_window:
  anchor: start_of_year
  duration: 1y
  step: 1y
  count: 2
aggregation: month
```

`custom` resolves windows **generically** from `time_window` — no preset template, no `period_offset`. The same config can be produced entirely in the visual editor (Time windows → `comparison_preset: custom`, then the **Custom settings** subsection).

### Custom Luxon X-axis and tooltip

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: month_over_month
aggregation: day
x_axis_format: dd.MM.yyyy
tooltip_format: DDDD, dd LLL yyyy HH:mm
```

### Raw watt-hours (no k, M)

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: year_over_year
force_prefix: none
```

### Legend and reference fill

```yaml
type: custom:energy-horizon-card
entity: sensor.energy_total
comparison_preset: month_over_year
show_legend: true
fill_reference: true
fill_reference_opacity: 20
connect_nulls: false
```

---

## Speckit reference

Design details and historical decisions live under `specs/` and in [`speckit.md`](speckit.md) (including the time-windows engine and public contracts). This file **documents behavior as implemented**; if an older contract disagrees with code, **`src/` wins**.

---

*Last aligned with code: types and logic in `src/card/types.ts`, `cumulative-comparison-chart.ts`, `time-windows/`, `ha-api.ts`, `axis/`, `utils/unit-scaler.ts`.*

---

## License

Energy Horizon
Copyright (C) 2026 Sebastian Sikora
https://github.com/hello-sebastian/Energy-Horizon

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

