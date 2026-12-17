# Releases and Migration

**How-to** for upgrading the card and adjusting YAML after breaking changes. For **every option name**, authoritative spelling lives in [Configuration and Customization](Configuration-and-Customization) (keep names identical to YAML keys).

## Where to find releases

- **GitHub Releases:** https://github.com/hello-sebastian/energy-horizon/releases  
- **Changelog (repo):** https://github.com/hello-sebastian/energy-horizon/blob/main/changelog.md

## Migration checklist template

For each release, document:

1. Breaking changes  
2. New options  
3. Deprecated/removed options  
4. Required YAML updates  
5. Verification steps after upgrade  

Cross-check option names against [Configuration and Customization](Configuration-and-Customization) before pasting YAML.

## Notable behavior changes

### 1.4.0 — Zero-as-gap rendering, gap-aware forecast, and #87 agreement

- **No breaking changes:** no renamed or removed options; both new keys default to sensible values. Displayed values do change where the #87 fix corrects stale-data reads — see the migration note below.
- **Zero-increment buckets render as gaps (new `zero_increment_as_gap`, default `true`):** buckets where the recorder reported a real `change: 0` (e.g. an unplugged device) now render as gaps — dashed carrier line, no area fill — regardless of `connect_nulls`; the tooltip keeps the zero value. `zero_increment_as_gap: false` restores the previous solid rendering. Data values are unchanged.
- **Gap-aware forecast (new `forecast_gap_handling`, default `"zero"`):** carry-forward-filled buckets count as zero consumption in the forecast by default; `"ignore"` excludes them and reproduces the pre-1.4.0 forecast exactly. Chart, panels, and tooltip are unaffected by the mode.
- **Panel / delta / tooltip agreement (#87):** the "TO THIS DAY" panel, the chart delta segment, and the tooltip now derive from one shared comparison moment and agree by construction; empty buckets in the current window are filled with the last known cumulative held flat (carry-forward now applies at hourly grain too). **Migration note:** for configs with stale or skewed LTS data the displayed values change — in the reported configuration the reference moves from 137.784 to the today-slot reference and the delta flips from +24.351 (+17.67 %) to −13.191 (−7.5 %), with the chip color and narrative flipping too. Users on the default `"zero"` also see forecast values change.
- **Performance (#80):** unchanged live updates skip redundant work — ~5 800× faster per unchanged update at the 5 000-point cap; rendering and outputs unchanged.
- **Time-zone correctness (#79):** month slots now build in the card's time zone instead of the browser's — fixes spurious or shifted month labels and an off-by-one forecast denominator when the two zones differ.

### 1.3.1 — Color-picker preset crash fix (#78)

- **Chart no longer blank with color-picker presets (#78, 1.3.0 regression):** the theme-color token names emitted by the editor's color picker (`primary`, `accent`, …) are now resolved to the active HA theme's palette colors instead of being rejected by the renderer; any value that cannot be parsed falls back to the card's brand default instead of crashing the paint.

### 1.3.0 — Transient preview & picker discoverability (909, 910)

- **No breaking changes:** no renamed, removed, or re-scoped options — existing YAML works unchanged, and the tech-debt program (911) left the configuration schema, i18n keys, rendering, and public API untouched.
- **Transient time-window preview:** a pair of arrow controls + reset in the top-right of the chart area step the displayed window to earlier/later periods — a quick look-back that never touches the card's configuration (shifted series in gray, `Preview: <period>` indication).
- **Card picker preview:** in the add-card picker the card is suggested for supported units (`kWh`, `Wh`, `MWh`, `m³`, `l`) with a sample configuration, and the card gallery renders a standard preview (demo series, time-limited upgrade to real data) instead of “There is no data to display for the selected period”.
- **Catalog listing:** the card is listed in the built-in **Marketplace** catalog (HA 2026.11+) and in the **default HACS** catalog.

### 1.2.0 — Full-coverage visual editor (908)

- **Full-coverage visual editor:** the Lovelace editor now exposes **every** configuration parameter, organized into seven sections — **General**, **Time windows**, **Panels**, **Formatting & Localization**, **Chart settings**, **Style**, **Diagnostics** (with subsections such as **Custom settings**, **Unit**, **Dates**, **Current series**, **Reference series**). **General** and **Time windows** are expanded by default. No YAML is required to configure the card.
- **New `custom` comparison preset:** `comparison_preset: custom` resolves windows **generically** from the `time_window` block (no preset template, no `period_offset`). In the editor, selecting `custom` shows the `time_window` sub-block (under the **Custom settings** subsection); switching back to a standard preset removes `time_window` and restores `period_offset: -1` in the config. `period_offset` is YAML-only — it is never a control in the visual editor.
- **Editor lifecycle stability:** expanded sections, focus/caret, and scroll now persist across HA re-renders; text-input emits are debounced; no spurious `config-changed` events on passive re-renders.
- **YAML mode is a first-class input path:** live preview (debounced), the last valid YAML **values** are saved without switching to Visual, and syntax errors are shown inline. HA re-serializes the config on save, so values persist but text formatting is canonicalized.
- **`comparison_mode` → `comparison_preset` migration in the GUI:** a legacy `comparison_mode` is migrated to `comparison_preset` when saving from the visual editor.
- **`neutral_interpretation` renamed to `neutral_threshold`:** the neutral-band key is now **`neutral_threshold`** (percent **T**). The old **`neutral_interpretation`** key is still accepted for backward compatibility (a deprecated alias; `neutral_threshold` wins when both are present) and will be removed in a future release. It is GUI-editable (General) — no longer YAML-only. The visual editor label is **"Neutral threshold"** with a **%** suffix.
- **`show_forecast` scope narrowed to the forecast line:** `show_forecast` now controls **only** the forecast **line on the chart**. The **Forecast | Total** panel is controlled independently by `show_forecast_total_panel` (shown when forecast data is available, not in single-window mode, and the flag is not `false`). The editor's `show_forecast_total_panel` control is always enabled (no longer disabled when `show_forecast` is off). **Migration note:** if you relied on `show_forecast: false` to hide the Forecast | Total panel, also set `show_forecast_total_panel: false`.
- **`language` editor field is a dropdown:** the editor's `language` field is now a picker over the available card dictionaries (en, pl, de, fr, nl) plus an **Auto (HA profile)** option, instead of a free-text input. Selecting **Auto** omits the `language` key so the card inherits the HA profile language.
- **`show_forecast` editor label renamed** to **"Show forecast on chart"** to make clear it toggles the chart line, not the panel.

### 1.1.0 — `interpretation` and `neutral_interpretation` (903)

- **`interpretation`:** optional; defaults to **`consumption`** (same narrative semantics as before). Set **`production`** for generation entities so “higher than reference” reads as success for the **narrative row**, **trend icon**, and **chart delta** colors. Delta chip **+/−** values are unchanged.
- **`neutral_interpretation`:** optional percent band **T** (default **2**); when the chip percent **p** satisfies **|p| ≤ T**, those same UI areas use **neutral** styling. YAML-only in 1.1.0; **GUI-editable since 1.2.0** (General).

### Forecast line default (`show_forecast`)

The forecast **line on the chart** is **shown by default** when a forecast can be computed. To hide the line:

```yaml
show_forecast: false
```

The boolean alias `forecast` is accepted and merged into `show_forecast` at load time (same meaning — prefer `show_forecast` in docs). Note that `show_forecast` affects **only the chart line** — the **Forecast | Total** panel is controlled separately by `show_forecast_total_panel` (see [Configuration and Customization](Configuration-and-Customization)).

### `comparison_preset` vs legacy `comparison_mode`

- **Canonical key:** `comparison_preset` — see comparison modes in [Configuration and Customization](Configuration-and-Customization#comparison-behavior).  
- **Deprecated:** `comparison_mode` — still read for old dashboards. If both are set, **`comparison_preset` wins**.

## Practical upgrade flow

1. Read release notes and `changelog.md` before updating.  
2. Update the card via the Marketplace (Settings → Updates), HACS, or manual file copy.  
3. Compare your YAML with [Configuration and Customization](Configuration-and-Customization); adjust renamed or new keys.  
4. Reload the dashboard and verify chart, summary, units, and forecast.  
5. If issues appear, use [Troubleshooting and FAQ](Troubleshooting-and-FAQ).

## Advanced YAML (`time_window`)

Custom windows can be set in YAML or in the visual editor (v1.2.0: `comparison_preset: custom` → Time windows section, **Custom settings** subsection). Full parameter tables and examples:

- Repo draft: [`specs/001-time-windows-engine/wiki-time-windows.md`](https://github.com/hello-sebastian/energy-horizon/blob/main/specs/001-time-windows-engine/wiki-time-windows.md)

After editing `time_window`, validate against the same option names you use for the rest of the card (`aggregation`, `comparison_preset`, etc.) in [Configuration and Customization](Configuration-and-Customization).
