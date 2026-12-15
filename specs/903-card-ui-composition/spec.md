# 903-card-ui-composition
> **Domain Reference** (layers 1 & 2 — source of truth for contracts and implementation)

**Domain**: Card UI Composition  
**Replaces**: `001-card-ui-enhancements`, `001-figma-ui-rollout`, `001-separate-style-logic`, `001-ha-theming-classes`  
**Primary code**: `src/card/cumulative-comparison-chart.ts`, `src/card/energy-horizon-card-styles.ts`  
**Last updated**: 2026-11-17  

## Clarifications

### Session 2026-04-21

- Q: How should invalid or non-canonical `interpretation` YAML values be handled? → A: **Case-insensitive** match to `consumption` \| `production`; if still not recognized, effective mode is **`consumption`** (same as omitting the key); optional diagnostic **console** message when card `debug: true`.
- Q: Should `interpretation: production` change user-visible wording in the Forecast \| Total panel? → A: **No** — Forecast \| Total strings stay **unchanged**; `interpretation` applies to **comparison narrative + chart delta** only (Option A).
- Q: (User) Neutral semantic band — A: Optional YAML **`neutral_threshold`** (non-negative **percent**). **Default `2`** when omitted (i.e. ±**2** percentage points relative to reference for deciding **neutral** vs better/worse). Narrative **icon** and **chart delta line** semantic colors follow this band; delta chip **numeric** values unchanged.
- Q: When the delta chip shows **missing data** (no reliable percent `p`), what semantic path for narrative + chart delta? → A: **Separate “no data” path** (Option B): dedicated **`localize()`** strings + styling **distinct** from neutral-band “similar” (and from success/warning).

---

<!-- NORMATIVE -->

## Current Behavior (normative)

The card renders as a Lovelace `custom:energy-horizon-card` web component built with Lit 3. Its visual layout is divided into distinct sections with semantic CSS class names. All card styles are defined in a dedicated styles module (`energy-horizon-card-styles.ts`) imported by the main card component; logic and styles are separated.

### Card sections and layout

| Section | CSS class | Description |
|---|---|---|
| Card container | `.ebc-card` | Root `ha-card` wrapper |
| Header | `.ebc-header` | Title, entity subtitle, icon container |
| Comparison panel | `.ebc-stats` | Two-column current/reference values + delta chip |
| Forecast panel | `.ebc-forecast` | Forecast end-of-period value and reference Total |
| Chart area | `.ebc-chart` | ECharts container |
| Warning bar | `.ebc-warning` | Bottom warning for incomplete reference series |

### Header behavior

- **Title**: displayed when not disabled via `show_title: false`. Defaults to entity's friendly name; falls back to `entity_id` if no friendly name; empty-string `title` is treated as absent (falls back to friendly name).
- **Entity subtitle**: second row below the title showing the raw `entity_id`; only visible when title is enabled.
- **Icon**: 42×42 px container with 24 px `ha-icon`/`ha-state-icon`. Displayed when not disabled via `show_icon: false`. Defaults to entity's icon attribute; if entity has no icon, no icon element is rendered.
- When both `show_title: false` and `show_icon: false`, the entire header area is omitted.

### Comparison panel

Two-column layout: **Current period** column (left) and **Reference period** column (right), each showing the cumulative value. A **delta chip** sits below or between the columns showing `+/−N.NN kWh | +/−N.N %` with a separator `|`.

- **Delta chip always visible**: even when the difference is zero (shows `0 kWh | 0 %`). When data is unavailable, shows placeholder `--- <unit> | -- %`; if unit is unavailable, shows `--- | -- %`.
- **Wrapped-line spacing**: when the chip wraps onto a second line in a narrow column, the vertical distance between its lines is one third of the horizontal gap (3 px vs 8 px).
- **Explicit sign**: absolute difference and percentage difference always carry `+` when positive and `−` (U+2212) when negative; zero values show no sign prefix.
- **Period qualifiers**: each column heading includes a compact caption from `formatCompactPeriodCaption` (abbreviated month names, HA time zone, `locale.time_format` for hourly-window clock portions). Locale follows: card `language` → HA user language → `en`.
- **Panel ↔ chart consistency**: the reference cumulative shown in the Reference column MUST equal the tooltip's reference row and the delta segment's reference endpoint at the today slot (see `902-chart-rendering-interaction`, FR-902-AC). The surfaces are equal **by construction**: panel and chart derive the reference value from one shared comparison moment via the same containment read — the chart receives no synced panel value and no second derivation exists. Reference-hole degradation follows the amended FR-902-AC: the panel shows its placeholder (`--- <unit> | -- %`), the delta segment is suppressed, and the tooltip reference row falls back to the hovered item's own series value.

### Narrative interpretation (summary row) and chart delta semantics

The card compares **current-period** cumulative total to **reference-period** cumulative total and surfaces the result in:

- A **narrative interpretation row** (text + trend icon) when enabled by visibility settings.
- The **delta segment** drawn on the chart between the two series at the relevant aggregation step.

**Interpretation mode** (`interpretation` in YAML; see Public Contract) selects whether the entity is treated as **consumption** or **production** for **semantic** evaluation only (what counts as “better” vs “worse”) in the **comparison narrative row** and **chart delta** affordances. It does **not** change user-visible text or labels in the **Forecast \| Total** panel (those remain governed by existing forecast / LTS copy per `901`). Numeric delta signs (`+/−` on the chip) remain mathematically correct in all modes; only **polarity of meaning** (positive vs negative vs **neutral** outcome), **semantic colors**, **trend icon choice**, and **wording** in the scoped areas follow the mode and the **neutral band** below.

**Neutral band (`neutral_threshold`)**: Optional YAML (see Public Contract). Value is a non-negative **percentage** `T` (e.g. `2` means **2%**). **Default `T = 2`** when the key is omitted. (Previously `neutral_interpretation`; that key remains a deprecated alias for backward compatibility and will be removed in a future release.) Let `p` be the **same signed percentage** already used for the delta chip’s percent column (percent change of current vs reference, identical sign convention as today’s chip). **Semantic outcome is neutral** when **`|p| ≤ T`** — “similar” / flat trend, **neutral** styling on the interpretation icon and chart delta segment. When **`|p| > T`**, apply the consumption/production table using the **sign** of `(current − reference)` (or equivalently the sign of `p`) as usual.

When **reference cumulative is zero** (or undefined for division), **neutral** applies only when **current** is also zero (or both missing); otherwise use signed comparison without a percentage band (see Edge Cases).

**Insufficient comparison data (no `p`)**: When the delta chip is in the **placeholder** state (no reliable signed percent **`p`** — e.g. `--- <unit> | -- %` / `--- | -- %`), the card MUST **not** treat the situation as **neutral-band** “similar” (`|p| ≤ T`). Instead, use a **separate insufficient-data path**: **dedicated** `localize()` strings for “cannot compare” / missing-data messaging and **muted or non-judgment** icon and chart delta styling that is **visually and semantically distinct** from success, warning, and neutral-band outcomes (see **FR-903-W**).

| Mode | Outside neutral band: `current > reference` | Outside neutral band: `current < reference` |
|---|---|---|
| **Consumption** (default when key omitted) | **Negative** outcome: warning semantics (e.g. higher usage vs reference) | **Positive** outcome: success semantics (e.g. lower usage) |
| **Production** | **Positive** outcome: success semantics (e.g. higher production) | **Negative** outcome: warning semantics (e.g. lower production) |

**Consistency requirement**: For a given mode and `T`, when **`p`** is available (or the reference-zero rule applies), the narrative interpretation icon, its semantic coloring, and the chart delta line MUST use the **same** mapping from **neutral vs sign of `(current − reference)`** to neutral vs success vs warning styling. When **`p`** is unavailable, narrative and chart delta MUST follow the **insufficient-data** path consistently with each other (**FR-903-W**).

All user-visible phrases for these rows MUST go through `localize()` with keys maintained per `905-localization-formatting` (including `en`, `pl`, `de`).

### Forecast | Total panel

Shown only when `show_forecast: true` (or the alias `forecast: true`). Displays:
- **Forecast**: projected consumption for the full current period (end-of-period estimate from `computeForecast`).
- **Total**: total consumption for the **full** reference period (entire LTS window of the reference series, not "to-date").

**Independence from `interpretation`**: User-visible labels and copy in this panel do **not** switch to “production” wording when `interpretation: production`; panel text remains as specified above and in `FR-903-I`.

The panel is completely absent from the DOM when `show_forecast: false`.

### Theming

The card consumes HA CSS custom properties from the host element. It does not define hardcoded colors for text or backgrounds. Key tokens: `--primary-text-color`, `--secondary-text-color`, `--accent-color`, `--ha-card-background`, `--card-background-color`, `--divider-color`. Switching HA themes (light/dark) causes the card to re-render with updated token values.

### Style separation architecture

- All CSS rules live in `src/card/energy-horizon-card-styles.ts`.
- The main component (`cumulative-comparison-chart.ts`) imports styles and does not define inline styles that mix with computation logic.
- Computation logic (data fetching, statistics, forecast) has zero imports from the styles module.
- A missing or broken styles import degrades visual appearance only; all data logic continues to function.

### Warning bar

A warning message about incomplete reference series data is shown exclusively in the `.ebc-warning` bar at the bottom of the card. It is not duplicated in the comparison panel.

---

## Public Contract

```yaml
# Card-level YAML (UI-composition relevant fields)
title: "My Solar"              # optional; empty string = absent; default: entity friendly name
show_title: true               # optional; default true
icon: "mdi:flash"              # optional; default: entity icon attribute
show_icon: true                # optional; default true
show_forecast: true            # optional; default true (alias: forecast)
language: "pl"                 # optional; card-level locale override
interpretation: consumption    # optional; consumption | production (case-insensitive); omit or invalid → consumption
neutral_threshold: 2           # optional; non-negative percent; neutral semantic band when |Δ%| ≤ this; omit → 2
```

CSS class contract (stable for Card-Mod and external style overrides):
```
.ebc-card         Root card container
.ebc-header       Header area (title + subtitle + icon)
.ebc-stats        Comparison panel (current | reference | delta chip)
.ebc-forecast     Forecast | Total panel
.ebc-chart        Chart area
.ebc-warning      Bottom warning bar
```

Period caption helper:
```typescript
// src/card/labels/compact-period-caption.ts
function formatCompactPeriodCaption(window: ComparisonWindow, options: CaptionOptions): string;
```

---

## Cross-domain Contracts

**Consumes from**:
- `900-time-model-windows`: `ComparisonWindow[]` for period qualifiers and window role labels. Invalid `time_window.offset` (and other time-window validation failures) MUST use the same card **configuration error** pattern as other `setConfig` failures: user-visible message, no chart (aligned with **US-900-8**).
- `901-data-pipeline-forecasting`: `ForecastStats` (`enabled`, `confidence`, `forecast_total`), reference series total for the **full** reference period.
- `902-chart-rendering-interaction`: chart container element ownership; `min-height` adjustments from renderer; delta segment styling aligned with interpretation semantics (see `902-chart-rendering-interaction`).
- `904-configuration-surface`: raw YAML fields listed in Public Contract, including `interpretation` and `neutral_threshold`; visual editor for `interpretation` (see `904-configuration-surface`); `neutral_threshold` may remain **YAML-only** (still preserved on merge).
- `905-localization-formatting`: resolved locale string, HA `time_format`, entity friendly name and icon from `hass` state; `localize()` keys for consumption- vs production-oriented narrative strings.

**Publishes to**:
- `902-chart-rendering-interaction`: chart container DOM element (Shadow DOM); HA theme CSS tokens from host element; semantic expectations for delta-line success/warning coloring tied to `interpretation`.
- `907-docs-product-knowledge`: user-facing documentation updates for the new option (README, README-advanced, wiki) and changelog entry targeting release **1.1.0**.

---

## Non-Goals

- Changing the HA data model or LTS API.
- Inverting or altering the **numeric** sign rules on the delta chip (`+/−` absolute and percent): those remain pure arithmetic comparisons; only semantic labeling, colors, icons, and narrative copy follow `interpretation`.
- Rebranding other Lovelace cards or dashboard elements.
- Mandatory Code Connect / Figma file editing.
- Providing hardcoded light/dark color palettes independent of HA theme tokens.
- Introducing additional chart element types beyond the current ECharts implementation (covered by domain 902).
- Rewording the **Forecast \| Total** panel (headings, labels, or forecast-related translation keys) based on `interpretation: production` — interpretation affects **comparison narrative + chart delta** only.
- Requiring a **visual editor** control for `neutral_threshold` in the first release (YAML is sufficient; editor may follow later).

---

<!-- EXECUTION -->

## User Stories

### US-903-1 — Clear card header with title, subtitle, and icon (P1)

As a user with multiple energy cards on my dashboard, I need each card to display the entity's friendly name as the title, its raw `entity_id` as a subtitle, and its icon in a consistent container, so I can immediately tell which entity each card monitors without guessing.

**Independent test**: Render card with various combinations: no title config, custom title, `show_title: false`, `show_icon: false`, entity with no icon → verify visible elements and omission of header area when both are disabled.

**Acceptance Scenarios**:

1. **Given** no `title` configured and entity has a friendly name, **When** the card renders, **Then** the friendly name appears as the title; the raw `entity_id` appears as a secondary subtitle below it.
2. **Given** `title: "My Solar"` configured, **When** the card renders, **Then** "My Solar" is the title; `entity_id` still appears as subtitle.
3. **Given** `show_title: false`, **When** the card renders, **Then** neither the title nor the `entity_id` subtitle is visible; the icon behavior follows the `show_icon` flag independently.
4. **Given** `title: ""` (empty string), **When** the card renders, **Then** the entity's friendly name is used (empty string treated as absent).
5. **Given** entity has no friendly name (or it is an empty string), **When** the card renders, **Then** the `entity_id` string is used as the title fallback.
6. **Given** `show_icon: false`, **When** the card renders, **Then** no icon element is rendered.
7. **Given** both `show_title: false` and `show_icon: false`, **When** the card renders, **Then** the entire header area is omitted from the DOM.
8. **Given** entity has no icon attribute and no `icon` is configured, **When** the card renders, **Then** no icon element is rendered; the title area still appears normally.

---

### US-903-2 — Two-column comparison panel with always-visible delta chip (P1)

As a user comparing this month to last month, I need the comparison panel to show both periods in a two-column layout with a single delta chip that always tells me the direction and magnitude of the difference — even when the difference is zero or data is unavailable — so I never have to look at two numbers and subtract them mentally.

**Independent test**: Render card with current > reference, current < reference, current = reference, and no data for delta — verify delta chip content and sign in all cases.

**Acceptance Scenarios**:

1. **Given** current > reference, **When** the comparison panel renders, **Then** the absolute difference shows `+` prefix and the percentage shows `+` prefix (e.g. `+12.5 kWh | +8.3 %`).
2. **Given** current < reference, **When** the comparison panel renders, **Then** both values show `−` prefix (e.g. `−12.5 kWh | −8.3 %`).
3. **Given** current = reference exactly, **When** the comparison panel renders, **Then** the delta chip shows `0 kWh | 0 %` without any sign prefix.
4. **Given** delta data is unavailable, **When** the comparison panel renders, **Then** the delta chip is still visible and shows `--- <unit> | -- %`; if unit is unavailable, shows `--- | -- %`.
5. **Given** two windows are configured, **When** the panel renders, **Then** each column heading includes a compact period caption (e.g. `Mar 2026` / `Mar 2025`) derived from `formatCompactPeriodCaption` in the HA time zone.
6. **Given** card locale is set to Polish, **When** month names render in captions, **Then** Polish-locale abbreviated month names are used (from Luxon/ICU, not hardcoded strings).

---

### US-903-3 — Forecast | Total panel with correct semantics (P1)

As a user seeing the forecast, I need the "Total" value to represent the complete consumption of the reference period (not just "to-date"), so I can make a meaningful apples-to-apples comparison between this period's forecast and what I actually consumed last year/month in full.

**Independent test**: With `show_forecast: true` and month-over-year preset, verify that "Total" shows the full prior-month consumption from LTS, not the partial "to-date" value; verify the panel is absent when `show_forecast: false`.

**Acceptance Scenarios**:

1. **Given** a forecast is available, **When** the panel renders, **Then** "Forecast" shows the projected full-period consumption and "Total" shows the full reference period's historical total.
2. **Given** incomplete reference data, **When** Total cannot be reliably computed, **Then** the card applies existing missing-data rules (warning bar); no fabricated value is shown.
3. **Given** `show_forecast_total_panel: false`, **When** the card renders, **Then** the entire Forecast | Total panel block is absent from the DOM. `show_forecast: false` does **not** hide the panel.
4. **Given** `computeForecast` returns `enabled: false` (too early in the period), **When** the card renders, **Then** the panel is still visible: the forecast value is shown as a placeholder, the Total column remains visible (full reference-window total, or a placeholder in single-window mode), and a warning-bar line explains why the forecast is unavailable.

---

### US-903-4 — HA theming and automatic light/dark adaptation (P1)

As a user who switches between HA's light and dark themes, I need the card to automatically adapt its colors for text, background, and accent elements to the active theme's CSS tokens, so the card always remains readable without any manual YAML changes.

**Independent test**: Switch HA theme between light/dark while the dashboard is open — card updates colors without page reload; no critical contrast failures on either theme with standard HA token values.

**Acceptance Scenarios**:

1. **Given** the light HA theme is active, **When** the card renders, **Then** text, background, and chart lines have sufficient contrast and no elements are invisible.
2. **Given** the dark HA theme is active, **When** the card renders, **Then** the card adapts colors from HA CSS tokens; no text or line elements become invisible.
3. **Given** the HA theme is changed dynamically (e.g. auto day/night), **When** the next card render cycle occurs, **Then** the card reflects the new theme without a manual page reload.

---

### US-903-5 — Semantic CSS classes for Card-Mod and external overrides (P2)

As an advanced user using Card-Mod, I need the card's main sections to have stable, semantic CSS class names reflecting their function (not visual details), so I can hide, resize, or restyle individual sections with a CSS rule without touching the card's logic files.

**Independent test**: Using only CSS rules targeting `.ebc-forecast`, hide the forecast section; confirm the section disappears and the rest of the card functions correctly.

**Acceptance Scenarios**:

1. **Given** a CSS rule targeting `.ebc-forecast`, **When** the rule sets `display: none`, **Then** the forecast section disappears and no other section is affected.
2. **Given** a CSS rule targeting `.ebc-chart`, **When** the rule changes `height`, **Then** only the chart area height changes; all data logic and statistics continue to function.
3. **Given** the list of CSS classes used on the card, **When** a new contributor reads the class names, **Then** they can identify without additional context which class corresponds to header, statistics, chart, forecast, and warning sections.

---

### US-903-6 — Style/logic separation (P2)

As a developer making visual changes, I need all CSS rules to live in `energy-horizon-card-styles.ts` and the main card component to import them without defining business-logic-adjacent styles inline, so I can change the color palette without ever opening the computation files.

**Independent test**: Edit only `energy-horizon-card-styles.ts` to change colors → visual output changes; computation, statistics, and forecast outputs are unaffected. Delete the styles import → card still fetches data and renders statistics correctly.

**Acceptance Scenarios**:

1. **Given** a color change applied only in `energy-horizon-card-styles.ts`, **When** the card is re-rendered, **Then** only visual properties change; no computation file is modified.
2. **Given** the styles import is removed (simulating a missing file), **When** the card runs, **Then** data fetching, statistics, forecast, and chart series remain fully functional; only visual degradation occurs.

---

### US-903-7 — Choose consumption vs production interpretation (P1)

As a user monitoring either energy use or on-site generation, I need to set whether the entity represents **consumption** or **production** so the card’s narrative, interpretation icon, and chart delta use the correct “better / worse” meaning for my context.

**Independent test**: Set `interpretation: production` in YAML (or choose Production in the editor), render with current > reference → success styling and production-oriented copy; set `interpretation: consumption` (or omit key) → legacy consumption semantics. Verify editor shallow-merge preserves other keys.

**Acceptance Scenarios**:

1. **Given** no `interpretation` key in YAML, **When** the card evaluates semantics for the narrative row and chart delta, **Then** behavior matches **consumption** mode (legacy: current > reference → negative outcome styling).
2. **Given** `interpretation: consumption`, **When** current cumulative is greater than reference, **Then** the narrative and delta use **negative-outcome** semantics (warning-style interpretation icon and delta styling); when current is less than reference, **positive-outcome** semantics apply.
3. **Given** `interpretation: production`, **When** current cumulative is greater than reference, **Then** the narrative and delta use **positive-outcome** semantics (success-style icon and delta styling); when current is less than reference, **negative-outcome** semantics apply.
4. **Given** the Lovelace editor is open, **When** the user selects **Consumption** or **Production** for interpretation, **Then** the value is shallow-merged into `_config` like other form fields and the card updates immediately (live preview).
5. **Given** YAML sets `interpretation: production` and the user edits another field in Visual mode, **When** config is saved, **Then** `interpretation` remains `production` unless explicitly changed.

---

### US-903-8 — Production mode: “more is better” copy and visuals (P1)

As a user analyzing **production**, I need higher current-period energy than the reference period to read as **positive**, with **trend-up** and **success** coloring on the interpretation icon and chart delta line, so the dashboard matches my mental model.

**Independent test**: `interpretation: production`, current > reference → localized strings describe greater production; icon is trend-up; interpretation icon and delta use success semantic colors. current < reference → localized strings describe lower production; trend-down; warning semantic colors.

**Acceptance Scenarios**:

1. **Given** `interpretation: production` and current > reference, **When** the narrative row renders, **Then** copy uses production-appropriate wording via `localize()` and the interpretation icon reflects an **up** trend with **success** semantic coloring.
2. **Given** `interpretation: production` and current < reference, **When** the narrative row renders, **Then** copy uses production-appropriate wording and the interpretation icon reflects a **down** trend with **warning** semantic coloring.
3. **Given** `interpretation: production`, **When** the chart draws the delta segment between series at the active step, **Then** its semantic color matches the same success vs warning mapping as the narrative row for that sign of `(current − reference)`.

---

### US-903-9 — Consumption mode preserves legacy behavior (P1)

As a user analyzing **consumption**, I need the card to behave **as today** when I use consumption mode or leave the default: higher current than reference should remain **negative** in meaning and **warning** in styling.

**Independent test**: `interpretation: consumption` or omitted key; compare to pre-feature baseline screenshots or golden expectations for current>ref vs current<ref narrative and delta colors.

**Acceptance Scenarios**:

1. **Given** `interpretation: consumption` (or omitted) and current > reference, **When** the narrative and delta render, **Then** the outcome is **negative** for meaning and uses **warning** styling for the interpretation icon and delta line (consistent with prior release behavior).
2. **Given** `interpretation: consumption` (or omitted) and current < reference, **When** the narrative and delta render, **Then** the outcome is **positive** for meaning and uses **success** styling for the interpretation icon and delta line.

---

## Edge Cases

1. **Entity no longer exists in HA**: card must not crash; title falls back to entity ID string; icon is omitted gracefully.
2. **Friendly name is an empty string**: treated as absent; `entity_id` is used as title.
3. **`show_title: false` and `show_icon: false`**: entire header area is omitted from the DOM (no empty placeholder).
4. **Delta value exactly zero**: `0 kWh | 0 %` is shown without any sign prefix; the chip remains visible.
5. **`period_offset` with a large negative value** (e.g. `-5`): period qualifier captions must still compute correct years/months reflecting the offset.
6. **Month name missing for rare locale**: fall back first to Luxon/ICU for that locale, then to English.
7. **Icon attribute absent on entity and no `icon` YAML**: no icon element rendered; title area not disrupted.
8. **Forecast | Total panel hidden (`show_forecast_total_panel: false`)**: the panel block is completely absent from the DOM — no empty container. `show_forecast: false` does **not** hide the panel (it only hides the forecast line on the chart).
9. **Forecast enabled but not yet available** (`ForecastStats.enabled = false`): the panel is still rendered; the forecast value is shown as a placeholder (consistent with the Total placeholder); the Total column shows the full reference-window total (or a placeholder in single-window mode); a warning-bar line explains why the forecast is unavailable.
10. **Theme switch mid-session**: the card responds to the next Lit render cycle triggered by HA's `hass` update propagation; no manual intervention required.
11. **Custom HA theme with extreme low-contrast colors**: the card is not responsible for correcting the overall theme; it must not use hardcoded colors that contradict the HA token system.
12. **`interpretation` missing, invalid, or differently cased in YAML**: parse **case-insensitively** against `consumption` and `production`. If the value does not match either after normalization, effective mode is **`consumption`**; the card must not crash. When `debug: true`, the card MAY log a diagnostic for unrecognized values.
13. **Neutral band**: When the delta chip’s **percentage** magnitude **`|p|`** is **≤** effective **`neutral_threshold`** (default **2**), semantic outcome is **neutral** for narrative icon and chart delta styling. When **`|p| > T`**, use consumption/production success vs warning per sign. **Delta chip text** still reflects actual values (no hiding of real +/−%).
14. **`neutral_threshold` invalid or negative in YAML**: treat as **default `2`**; do not crash. Extremely large values (e.g. ≥ 100) effectively make **neutral** always (document in tests).
15. **Reference cumulative is zero** (or percent undefined): **neutral** only when **current** is also zero (or both missing); otherwise classify by sign of `(current − reference)` without applying the percent band.
16. **Narrative row hidden** (`show_narrative_comment: false` or equivalent): interpretation mode and **neutral band** MUST still apply to **chart delta** coloring and any other visible interpretation affordances.
17. **Delta chip placeholder (missing comparison / no `p`)**: Use the **insufficient-data** path (**dedicated** `localize()` copy + **muted / non-judgment** styling); MUST **not** reuse neutral-band “similar” styling. Chart delta segment follows the same non-judgment semantics.

---

## Functional Requirements

- **FR-903-A (Title behavior)**: The card MUST display the entity's friendly name as the title by default. When `title` is configured with a non-empty string, that string MUST be used. An empty-string `title` MUST be treated as absent (falls back to friendly name). When entity has no friendly name, the entity ID MUST be used.

- **FR-903-B (Entity subtitle)**: When the title is visible, the raw `entity_id` MUST appear as a secondary subtitle row below the title. The subtitle MUST be hidden when `show_title: false`.

- **FR-903-C (Icon)**: The card MUST display an icon to the left of the title in a 42×42 px container with a 24 px `ha-icon`/`ha-state-icon`. Default: entity's icon attribute. Configurable via `icon` YAML field. Hidden when `show_icon: false`. When entity has no icon and no `icon` is configured, no icon element is rendered.

- **FR-903-D (Header omission)**: When both `show_title: false` and `show_icon: false` are set, the entire header area MUST be omitted from the rendered DOM.

- **FR-903-E (Two-column comparison panel)**: The comparison panel MUST display current-period and reference-period cumulative values in a two-column layout. Each column heading MUST include a compact period qualifier generated by `formatCompactPeriodCaption` using the HA instance time zone and the card label locale.

- **FR-903-F (Delta chip — always visible)**: The delta chip MUST always be rendered. When data is available, it shows `+/−absolute | +/−percentage`. When difference is zero, it shows `0 kWh | 0 %` without sign prefix. When data is unavailable, it shows `--- <unit> | -- %`; if unit is also unavailable, shows `--- | -- %`.

- **FR-903-G (Explicit sign on differences)**: Absolute difference and percentage difference MUST carry an explicit `+` prefix when positive and `−` (U+2212) when negative. Zero values MUST have no sign prefix.

- **FR-903-H (Period qualifiers — locale and time zone)**: `formatCompactPeriodCaption` MUST use the HA instance time zone for all boundary computations. Locale cascade: card `language` → HA user language → `en`. Optional HA `locale.time_format` applies to clock portions of hourly-window captions. Abbreviated month names MUST come from Luxon/ICU — no hardcoded per-locale dictionaries.

- **FR-903-I (Forecast | Total panel — semantics)**: "Total" in the Forecast panel MUST represent the full LTS consumption of the reference period (entire configured reference window), not a partial "to-date" subset. "Forecast" MUST represent the projected full-period consumption from `computeForecast`.

- **FR-903-J (Forecast panel visibility)**: The Forecast | Total panel MUST be rendered when `show_forecast_total_panel` is not `false` — independently of `show_forecast` (which controls only the forecast line on the chart) and independently of whether the forecast value is currently computable. When `show_forecast_total_panel: false`, the entire panel block MUST be absent from the DOM. The panel MUST be shown in single-window mode as well (the Total column then shows a placeholder, since no reference window exists).

- **FR-903-K (Warning bar placement)**: Warnings about incomplete reference series data MUST appear exclusively in the `.ebc-warning` bar at the bottom. They MUST NOT be duplicated in the comparison panel body.

- **FR-903-L (Historical value removal)**: The "Historical value" statistic row MUST NOT appear in the forecast section. Only "Consumption in reference period" is retained for the reference total. The `forecast.historical_value` translation key MUST be removed from all translation files.

- **FR-903-M (HA theming via CSS tokens)**: The card MUST read HA theme colors exclusively from CSS custom properties on the host element. Hardcoded colors for text, backgrounds, or accents that contradict the HA token system are forbidden. Switching HA themes MUST cause the card to re-render with updated token values.

- **FR-903-N (Semantic CSS class names)**: Main card sections MUST use stable, function-named CSS classes: `.ebc-card`, `.ebc-header`, `.ebc-stats`, `.ebc-forecast`, `.ebc-chart`, `.ebc-warning`. Class names MUST NOT encode visual details (colors, sizes). Additional classes follow the same `ebc-*` semantic naming convention.

- **FR-903-O (Style/logic separation)**: All CSS rules MUST be defined in `src/card/energy-horizon-card-styles.ts`. The main component imports this module; it does not define computation-adjacent inline styles. Computation logic files MUST have zero imports from the styles module. Style absence MUST degrade only visual appearance, not data or logic.

- **FR-903-P (Interpretation YAML)**: The card MUST accept `interpretation` with allowed values **`consumption`** and **`production`**, matched **case-insensitively**. When the key is **omitted** or the value is **not** `consumption` or `production` after that parse, the effective mode MUST be **`consumption`**. When `debug: true`, an unrecognized value MAY produce a **console** diagnostic; the card MUST NOT enter a configuration-error render state solely due to an invalid `interpretation` string.

- **FR-903-V (Neutral band YAML)**: The card MUST accept optional **`neutral_threshold`**: a **non-negative** number interpreted as **percent** `T` for the neutral semantic band. When **omitted**, **`T` MUST default to `2`**. (Previously `neutral_interpretation`; that key remains a deprecated alias for backward compatibility and will be removed in a future release.) When the value is **negative**, **non-numeric**, or otherwise invalid, **`T` MUST default to `2`**; the card MUST NOT crash. Semantic **neutral** (icon + chart delta styling) applies when **`|p| ≤ T`** per the normative definition in “Narrative interpretation…”, where `p` is the same chip percentage **when available**; **reference = 0** follows Edge Case 15. When **`p`** is **not** available, **FR-903-W** applies instead of this band.

- **FR-903-Q (Semantic mapping)**: **When `p` is available** (or the reference-zero rule applies without placeholder chip): **After** applying **FR-903-V** (including neutral when **`|p| ≤ T`** or the reference-zero rule): for **`consumption`**, when outside the neutral band, `current > reference` MUST map to **negative** semantic outcome (warning styling); `current < reference` MUST map to **positive** semantic outcome (success styling). For **`production`**, when outside the neutral band, the mapping MUST be **inverted**: `current > reference` → **positive** outcome; `current < reference` → **negative** outcome.

- **FR-903-R (Cross-UI consistency)**: The narrative interpretation row (when visible) and the chart delta segment MUST use the **same** semantic color and trend meaning for the same **neutral vs positive vs negative** outcome derived from **`interpretation`**, **`neutral_threshold`**, and `(current − reference)` / `p`, **or** the **insufficient-data** outcome when **`p`** is unavailable (**FR-903-W**).

- **FR-903-W (Missing delta data — interpretation)**: When the comparison delta is in the **placeholder** state (no reliable signed percent **`p`** for semantics), the narrative row (when visible) MUST use **dedicated** `localize()` keys for **insufficient comparison data** — **not** success, warning, or neutral-band strings. Icon and chart delta styling MUST be **muted / non-judgment** and MUST **not** match neutral-band (“similar”) styling. Narrative and chart MUST remain **mutually consistent** on this path.

- **FR-903-S (Localization)**: All new or revised user-visible strings for interpretation (including production-specific copy, **neutral-band** copy, and **insufficient-data** copy for the **comparison narrative** and chart delta affordances) MUST be implemented via `localize()` with keys in **`en`**, **`pl`**, and **`de`** per `905-localization-formatting`.

- **FR-903-T (Editor parity)**: The visual editor MUST expose interpretation as **two options** (Consumption / Production), defaulting to **Consumption**, with shallow-merge behavior consistent with `904-configuration-surface`.

- **FR-903-U (Forecast panel — interpretation)**: The Forecast \| Total panel MUST **not** alter user-visible strings, headings, or translation keys based on `interpretation`; forecast and total presentation remain as in `FR-903-I` regardless of mode.

- **FR-903-X (Thin element state paths)**: The card element MUST NOT contain ready-state computation. Unit scaling MUST live in `src/utils/unit-scaler.ts` as the pure `applyUnitScalingToSeries(series, rawUnit, options?)` (shared with the ready-state pipeline, **FR-901-R**) — no element access, `force_prefix` as a parameter — and `_loadData`, `_buildDemoState`, and `_firePickerRealDataQuery` MUST be under 60 lines of orchestration each (fetch/load → single `buildReadyState(...)` call). The element retains only element-state concerns: load generation, the preview-loading flag, entity-unit lookup, debug logging, and the point-cap / no-data terminal states. Rendered output MUST NOT change (FR-019). (Satisfied as of 2026-11-16, 911/TD-2.)

- **FR-903-Y (Card state discriminated union)**: The card element's state MUST be the `CardState` discriminated union on `status`: `LoadingState | ErrorState | NoDataState | ReadyState`. `ReadyState` MUST require `comparisonSeries`, `summary`, `forecast`, `textSummary`, `period`, `resolvedWindows`, `mergedTimeWindow`, and `chartTime`, and carry an optional nested `preview?: PreviewSnapshot` (`shift` + `series?` + `windows?` + `chartTime?`) — the four former flat `previewShift` / `previewSeries` / `previewWindows` / `previewChartTime` state fields MUST NOT exist at the top level of the state. `ErrorState` MUST require `errorMessage`. The live preview shift MUST remain an element field (`previewShift` on the element) and MUST NOT be part of `CardState`. `render()` and `updated()` MUST contain zero non-null assertions on state (the "ready implies the chart data is present" and "preview fields exist only while a preview is active" invariants are compiler-enforced). Rendered output MUST NOT change (FR-019). (Satisfied as of 2026-11-17, 911/TD-11.)

- **FR-903-Z (Narrative engine — pure domain functions)**: The comparison-narrative logic of the card element MUST live as pure functions in `src/card/narrative/` (no DOM, no element access): (a) `forecastDisabledReasonKey(reason: ForecastDisabledReason | undefined): string` — the 6-value mapping of forecast-disabled reasons to warning-bar i18n keys (`insufficient_buckets` and `below_percent_threshold` share the "too early in the period" copy; `zero_reference_in_range`, `no_reference`, `no_split` map to their dedicated keys; `invalid_period` and an absent reason fall back to the generic unavailable key); (b) `resolveNarrativeSegment({ outcome, neutralKind, language, entityKind, values }): NarrativeSegment` — the 4-branch selection over `interpretationSemantics.outcome`: `insufficient_data` → the dedicated muted path (FR-903-W, no vars); `neutral` with `percent_band` → the `{entityKind}.neutral_band` emphasis sentence; `neutral` otherwise → the muted `{entityKind}.similar` sentence (vars: `referencePeriod` only); `positive` / `negative` → `higher` / `lower` per the FR-903-Q polarity table (consumption: negative→higher, positive→lower; production: positive→higher, negative→lower), with emphasis vars. The result carries the localization key, the interpolation vars to pass, the raw emphasis template when the key exists in the active language or the `en` fallback (FR-903-NE), and a muted flag. `render()` MUST only format the segment values and wrap the result in Lit. Rendered output MUST NOT change (FR-019). (Satisfied as of 2026-11-17, 911/TD-8.)

- **FR-903-AA (Card view model — pure display model, thin template)**: All display values the card prints MUST be computed by the pure function `buildCardViewModel(state: CardState, config: CardConfig, hass: HomeAssistant, localize: LocalizeFunction): CardViewModel` in `src/card/view-model.ts` (no DOM, no element access). `CardViewModel` MUST be a discriminated union on `status` mirroring `CardState`: `{ status: "loading" }`, `{ status: "error"; messageKey: string; errorParams?: Record<string, string | number> }`, `{ status: "no-data" }`, and `ReadyCardViewModel` for the ready state. `ReadyCardViewModel` MUST own, precomputed and preformatted: the header block (`showTitle` / `showIcon` / `shouldRenderHeader` / `effectiveTitle` / `effectiveIcon` / `entityState`); the display unit (summary unit → entity `unit_of_measurement`); the formatted current/reference cumulative values and the delta-chip absolute + percent strings (via the shared signed-number formatter); the period captions and full aria-labels; the `singleWindow` and `showComparisonSection` gates; the Forecast | Total panel block (`showForecastTotalPanel` — gated by `show_forecast_total_panel` only —, `forecastUnit`, formatted `forecastValueText`, `forecastConfidenceText`, `panelTotalText`); the interpretation semantics tone + icon and the rendered `narrativeBody` (FR-903-Z selection, FR-903-NE emphasis) with the `showNarrativeSection` gate; the `warningMessages` list + `showWarningStrip` gate; and the preview indication text + no-data flag derived from `state.preview`. The display gate for the preview indication MUST stay on the element field `previewShift < 0` (FR-903-Y), as MUST the picker-mode control non-interactivity (visible, inert — 909 FR-022–FR-025) and the `_previewLoading` overlays. The missing-translation-key → error escalation (FR-903-NE) MUST stay an element concern: the element passes a `localize` bound to its `_localizeOrError`. The element's `render()` MUST be a thin template over the view model: under 200 lines, with no `compute*` / `format*` domain calls except destructuring of the VM (localization of static UI strings and the element-only preview gating excepted). `formatSigned` and `textSummaryNarrativeWithEmphasis` MUST NOT live in the element file. Every card state MUST be unit-testable through `buildCardViewModel` alone (ready / no-data / error / preview / single-window). Rendered output MUST NOT change (FR-019). (Satisfied as of 2026-11-17, 911/TD-9.)

- **FR-903-AB (Picker session + renderer config — element modules)**: The picker preview behavior and the ECharts renderer-config construction MUST live in element-free modules that consume the element only through narrow host interfaces, so both are unit-testable without a DOM: (a) `src/card/picker/attach-picker.ts` — `attachPicker(host: PickerHost, config: CardConfig | undefined, onState: (state: CardState) => void): PickerController` returns the picker session controller (`startSession(now)` / `onDisconnected()`) which the element MUST create lazily, exactly once per element instance (the real-data "fired at most once" flag is per controller and spans repeated `setConfig` calls on the same instance; the picker rebuilds the element per session, so a new element starts a new session — 910 FR-014, research R4). `PickerHost` MUST expose only live values read on every call: `hass`, `preview`, `cardConfig`, `state`, `mergedTimeWindow`, `loadGeneration`, `bumpLoadGeneration()`; the mount-time `config` is a fallback for hosts whose live `cardConfig` is absent, and the live config always wins. Both state producers MUST consume the shared `buildReadyState` pipeline (911/TD-2): `buildPickerDemoState` — the deterministic demo series built synchronously so the picker renders a full chart with no query on the critical path (910 FR-011/FR-014; unit from the entity's supported `unit_of_measurement`, else `"kWh"`) — and the one-shot, time-limited real-data upgrade through `queryRealDataWithLimit` (910 FR-007/FR-008): success with a current series upgrades the preview in place on the demo state's windows/timeline; failure/timeout/empty keeps the demo; a stale result is discarded via the load generation (bumped on re-configuration and on `onDisconnected`). The element keeps only the mount: `startSession(new Date())` in the `setConfig` preview branch, `onDisconnected()` in `disconnectedCallback`, and the `_state` write-through in `onState`. (b) `src/card/renderer-config.ts` — `buildRendererConfig(host: RendererConfigHost, fullTimeline?: number[]): ChartRendererConfig` MUST be a verbatim move of the element's `_buildRendererConfig` / `_resolveChartTheme`, reading only the host surface: the element concerns `localizeOrError` (the FR-903-NE missing-translation-key → error escalation), `interpretationSemantics()`, `mergedDurationMs()`, and the `hostNode` for the CSS theme-token reads; `resolveChartTheme(node, primaryColor?)` MUST take its documented fallbacks when `getComputedStyle` is absent; `isForecastLineVisible(config)` and `clampOpacity(value)` (0–100 clamp, fallback `30`, preserving the original `Number(null) === 0` edge) MUST be exported from the module — the element re-exports `isForecastLineVisible` so the existing import graph is unchanged. The element file MUST stay under 1200 lines (911 SC-003). Rendered output MUST NOT change (FR-019): the picker golden tests and the full test suite MUST pass with unchanged expected values. (Satisfied as of 2026-11-18, 911/TD-14.)

---

## Key Entities

- **`CardConfig`**: YAML configuration object. UI-relevant fields: `title`, `show_title`, `icon`, `show_icon`, `show_forecast` (alias `forecast`), `language`, `interpretation` (`consumption` | `production`; omit → `consumption`), `neutral_threshold` (optional percent `T` for neutral band; omit → `2`).
- **`Interpretation` mode**: Selects consumption vs production **semantic** polarity for the **comparison narrative row** and **chart delta** (outside the neutral band); does not change arithmetic delta signs on the chip; does not change Forecast \| Total copy.
- **`neutral_threshold`**: Percent threshold `T` such that **`|p| ≤ T`** yields **neutral** styling for narrative icon and chart delta; independent of delta chip numeric display.
- **Header section** (`.ebc-header`): Contains icon container (42×42 px), title line (friendly name or configured string), and entity subtitle line (`entity_id`).
- **Comparison panel** (`.ebc-stats`): Two-column current/reference cumulative values, compact period captions, single delta chip (`+/−absolute | +/−percentage`).
- **Forecast | Total panel** (`.ebc-forecast`): Shows `ForecastStats.forecast_total` (Forecast) and the full reference period total (Total). Absent when `show_forecast: false`.
- **Delta chip**: Always-visible inline element. Three states: data available (signed values), zero (unsigned zero), data unavailable (`--- <unit> | -- %`).
- **`formatCompactPeriodCaption`**: Function in `src/card/labels/compact-period-caption.ts` producing compact date qualifiers from `ComparisonWindow` bounds in the HA time zone and resolved label locale.
- **Warning bar** (`.ebc-warning`): Bottom-of-card element for incomplete-reference-series warnings; never duplicated in the stats panel.
- **`energy-horizon-card-styles.ts`**: The sole CSS definition module; imported by the main card component.

---

## Success Criteria

- **SC-903-1**: Every rendered card on a dashboard shows a meaningful title without additional manual configuration for entities that have friendly names defined in HA.
- **SC-903-2**: The delta chip is visible in 100% of test scenarios (including zero difference and missing data states); users confirm instant direction comprehension without comparing raw numbers.
- **SC-903-3**: An advanced user using only CSS rules targeting semantic `.ebc-*` class names can hide or resize any major card section within 10 minutes, without consulting implementation files.
- **SC-903-4**: Switching HA themes (light/dark) with at least 5 standard HA themes produces no critical contrast failures on key card elements.
- **SC-903-5**: Removing the styles import from the main component causes only visual degradation; all data fetching, statistics computation, and forecast remain functional.
- **SC-903-6**: With `interpretation: production`, users correctly identify “better” vs “worse” outcomes in **90%+** of moderated test cases where current and reference differ, without referring to raw numbers alone.
- **SC-903-7**: With default or explicit `interpretation: consumption`, side-by-side comparison with the prior release shows **no** unintended change to semantic colors or consumption-oriented wording for the same data.
- **SC-903-8**: Automated or manual test suites cover both interpretation modes for at least: current > reference, current < reference, and missing key / explicit consumption.
- **SC-903-9**: With default **`neutral_threshold`** (or explicit `2`), cases where **`|p| ≤ 2`** show **neutral** narrative + chart delta styling; with **`neutral_threshold: 0`**, neutral applies only when **`p`** is exactly zero (strict band).

---

## Assumptions

- Entity friendly names and icon attributes are available from the HA `hass.states` registry at render time; no additional API calls are required.
- HA icon collection is MDI (`mdi:*`) accessed via `ha-icon`/`ha-state-icon` web components.
- `period_offset` configuration correctly shifts the reference period's `start`/`end` dates; `formatCompactPeriodCaption` reuses the already-computed `ComparisonWindow` bounds.
- The `−` sign for negative differences is U+2212 (minus sign) or a regular hyphen-minus (`-`), following existing project formatting conventions.
- `anomalousReference` from `ForecastStats` may optionally be surfaced in the UI (e.g. a confidence indicator); the specific presentation is an implementation detail not normatively specified here.
- The forecast panel displays the confidence level through the localized keys `forecast.confidence.{low|medium|high}` (see `905-localization-formatting`); the raw enum value from `ForecastStats` is never rendered directly.
- **Interpretation** generalizes “entity semantics” beyond electricity; wording may say “energy” or be generic per copy review, but behavior is the same for any cumulative statistic exposed by the card.
- **`neutral_threshold`** defaults to **2** percent when omitted, matching a common “close enough” band; power users may set **`0`** for strict neutrality only at exact balance (per **SC-903-9**).
- Automated tests, changelog entry **1.1.0**, and README / README-advanced / wiki updates for this feature are tracked under `907-docs-product-knowledge` and `tasks.md` for this feature.

---

## Narrative Engine Refactor

> **Update targeting v1.1.0** — Cross-domain: `900-time-model-windows` (step classifier input), `905-localization-formatting` (key schema migration).

### Background

The comparison narrative currently classifies the comparison step by examining the *geometry* of resolved date windows (`resolvedWindowsAreConsecutiveCalendarMonths`). This produces incorrect copy for users with non-standard billing cycles (e.g. `offset: +15d`) and for YoY/MoY presets with a custom `offset` — all fall through to "last year" phrasing regardless of the declared step. Additionally, the flat translation key structure is entity-kind-unaware, making production-oriented copy fragile.

### Current behavior (bugs)

- `resolvedWindowsAreConsecutiveCalendarMonths()` compares `startOf("month")` boundaries — windows with `offset` (e.g. `+15d`) are not recognized as month-over-month.
- The boolean flag `isMom` drives key selection between `text_summary.*_mom` and `text_summary.*` (worded as "last year").
- Any non-standard cycle (`16d`, `1w`, `3M`) and any YoY/MoY preset with a custom `offset` falls to "last year" templates — **incorrect narrative**.
- `interpretation` (from this spec) is not considered by `isMom` — production entities can receive "last year" copy.

### Target behavior — Step classifier (`classifyComparisonStep`)

A pure function based solely on `mergedTimeWindow.step`:

| `step` value | `StepKind` |
|---|---|
| `1d` | `"day"` |
| `1w` | `"week"` |
| `1M` | `"month"` |
| `1y` | `"year"` |
| anything else (e.g. `16d`, `3M`, `2w`, `undefined`) | `"reference"` |

**Key property**: classification comes from declared intent (`step: 1M`), not from the geometry of computed dates. Windows with `offset: +15d` and `step: 1M` correctly receive `StepKind = "month"`.

### Target behavior — Translation key structure (three-layer)

Full schema documented in `905-localization-formatting`. Summary:

```
text_summary.{entityKind}.{trend}   ← full sentences; variable {{referencePeriod}}
text_summary.period.{stepKind}       ← period phrases; 0 variables
text_summary.no_reference            ← shared; no reference data state
text_summary.insufficient_data       ← shared; no reliable p (FR-903-W path)
```

- `entityKind` ∈ `{ consumption, production, generic }`
- `trend` ∈ `{ higher, lower, similar }`
- `stepKind` ∈ `{ day, week, month, year, reference }`

**Fallback chain** (order of key lookup):

```
text_summary.{entityKind}.{trend}
    ↓ missing
text_summary.generic.{trend}
    ↓ missing (must not occur — generic is the mandatory baseline)
error state (as today per FR-905-F)
```

`text_summary.insufficient_data` and `text_summary.no_reference` are **shared** — no `{entityKind}` segment.

### Target behavior — Entity kind mapping

`interpretationToEntityKind(interpretation: string | undefined): EntityKind` maps:
- `"consumption"` → `"consumption"`
- `"production"` → `"production"`
- any other value including `undefined` → `"consumption"`

`CardConfig` gains **no new field**. The existing `interpretation` YAML key is the sole input.

### User Stories (Narrative Engine)

#### US-903-N1 — Custom billing cycle renders correct period copy (P1)

As a user with `offset: +15d` and `duration: 1M` (billing cycle starting on the 15th), I want the narrative to say "higher than in the previous month" — not the incorrect "in the same period last year" — so the copy matches my actual billing context.

**Independent Test**: Configure `step: 1M`, `offset: +15d`, current > reference. Verify narrative contains `text_summary.period.month` phrase, not `text_summary.period.year`.

**Acceptance Scenarios**:

1. **Given** `step: 1M` and `offset: +15d`, **When** the narrative renders with `trend: higher`, **Then** it uses `text_summary.period.month` regardless of window date geometry.
2. **Given** `step: 1M` spanning a year boundary (e.g. w0=Feb 2026, w1=Dec 2025), **When** `classifyComparisonStep("1M")` is called, **Then** it returns `"month"`, not `"year"`.

---

#### US-903-N2 — Weekly report uses week-specific period phrase (P1)

As a user with `step: 1w`, I want the narrative to say "higher than in the previous week" — not a phrase mentioning a year — so the copy is meaningful for my reporting cadence.

**Acceptance Scenarios**:

1. **Given** `step: 1w`, **When** `classifyComparisonStep("1w")` is called, **Then** it returns `"week"`.
2. **Given** `step: 1w` and `trend: lower`, **When** the narrative renders, **Then** it includes the `text_summary.period.week` phrase.

---

#### US-903-N3 — Non-standard 16-day window shows neutral reference phrase (P1)

As a user with `step: 16d`, I want the narrative to say "higher than in the reference period" — a neutral phrase that makes no false claim — rather than incorrectly referencing a week or a year.

**Acceptance Scenarios**:

1. **Given** `step: 16d`, **When** `classifyComparisonStep("16d")` is called, **Then** it returns `"reference"`.
2. **Given** `step: undefined`, **When** `classifyComparisonStep(undefined)` is called, **Then** it returns `"reference"` as a safe fallback.

---

#### US-903-N4 — Translator adds a new language with minimal key set (P2)

As a translator adding Czech (`cs`), I want to provide only the 11 mandatory keys (`generic.higher`, `generic.lower`, `generic.similar`, `generic.neutral_band`, `period.day`, `period.week`, `period.month`, `period.year`, `period.reference`, `no_reference`, `insufficient_data`) and have a fully functional card without needing to translate `consumption.*` and `production.*` immediately.

**Acceptance Scenarios**:

1. **Given** a language file with only `generic.*`, `period.*`, `no_reference`, and `insufficient_data`, **When** the card renders with `interpretation: production`, **Then** it resolves via `text_summary.generic.{trend}` fallback with no error state.

---

#### US-903-N5 — Developer adds a new entity kind without touching render logic (P2)

As a developer adding `export` (grid export) entity kind, I want to add 3 translation keys per language and one line in `interpretationToEntityKind()`, without modifying narrative rendering templates or logic.

**Acceptance Scenarios**:

1. **Given** `export.*` keys present, **When** the narrative renders with the `export` entity kind, **Then** `text_summary.export.{trend}` is used.
2. **Given** `export.*` keys absent, **When** the narrative renders, **Then** automatic fallback to `text_summary.generic.{trend}` requires zero render-logic changes.

---

### Edge Cases (Narrative Engine)

| ID | Scenario | Input | Expected `StepKind` | Expected narrative |
|---|---|---|---|---|
| EC-N1 | MoM + offset | `step: 1M`, `offset: +15d` | `month` | "previous month" phrase |
| EC-N2 | Month-end boundary | `step: 1M`, w0=2026-05-31, w1=2026-04-30 | `month` | "previous month" phrase |
| EC-N3 | February (non-leap) | `step: 1M`, w0=2025-03-30, w1=2025-02-28 | `month` | "previous month" phrase |
| EC-N4 | February (leap) | `step: 1M`, w0=2024-03-29, w1=2024-02-29 | `month` | "previous month" phrase |
| EC-N5 | Year boundary in 1M | `step: 1M`, w0=2026-02-15, w1=2025-12-15 | `month` | "previous month" (NOT "year") |
| EC-N6 | YoY proper | `step: 1y` | `year` | "same period last year" phrase |
| EC-N7 | MoY (year step, month duration) | `step: 1y`, `duration: 1M` | `year` | "same period last year" phrase |
| EC-N8 | Week | `step: 1w` | `week` | "previous week" phrase |
| EC-N9 | Day | `step: 1d` | `day` | "previous day" phrase |
| EC-N10 | 16-day window | `step: 16d` | `reference` | "reference period" phrase |
| EC-N11 | Quarter | `step: 3M` | `reference` | "reference period" (no `quarter` StepKind in this iteration) |
| EC-N12 | `step` undefined | `step: undefined` | `reference` | "reference period" (safe fallback) |
| EC-N13 | Missing `production.*` in language | `interpretation: production`, lang=`cs` | — | Fallback to `generic.*` |
| EC-N14 | `insufficient_data` path | No reliable `p` (FR-903-W) | n/a | `text_summary.insufficient_data` — no `{{referencePeriod}}` |
| EC-N15 | `no_reference` | No reference data | n/a | `text_summary.no_reference` — no `{{referencePeriod}}` |
| EC-N16 | Period phrase grammar | `step: 1M`, lang=`pl` | — | `period.month` = "w poprzednim miesiącu" (correct case/preposition after comparative) |

### Functional Requirements (Narrative Engine)

- **FR-903-NA**: `classifyComparisonStep(step: string | undefined): StepKind` MUST be a pure function with zero side-effects, no access to `ResolvedWindow` date geometry, and a deterministic mapping from step string to `StepKind` per the normative table above.

- **FR-903-NB**: `resolvedWindowsAreConsecutiveCalendarMonths()` and the `isMom` flag MUST be removed from `cumulative-comparison-chart.ts` and any file where they are defined or consumed.

- **FR-903-NC**: Translation keys matching the pattern `text_summary.*_mom` MUST be removed from all language JSON files (`en`, `pl`, `de`, and any others present).

- **FR-903-ND**: The three-layer key structure (`text_summary.{entityKind}.{trend}`, `text_summary.period.{stepKind}`, `text_summary.no_reference`, `text_summary.insufficient_data`) MUST be present in all supported language files. The `generic.*` subset is mandatory for every language; `consumption.*` and `production.*` are optional per language (see `905-localization-formatting`).

- **FR-903-NE**: The fallback chain MUST be implemented in the narrative rendering path: attempt `text_summary.{entityKind}.{trend}` → on missing, attempt `text_summary.generic.{trend}` → on missing, enter the existing error state. Implementation MUST use a key-existence check (`hasTranslationKey()` or equivalent guard in `getRawTemplate`), not try/catch on the error state.

- **FR-903-NF**: `interpretationToEntityKind(interpretation: string | undefined): EntityKind` MUST map `"consumption"` → `"consumption"`, `"production"` → `"production"`, and any other value (including `undefined`) → `"consumption"`. `CardConfig` MUST NOT gain a new field.

- **FR-903-NG**: An automated test or build-time validation MUST assert that the 11 mandatory keys (`generic.higher`, `generic.lower`, `generic.similar`, `generic.neutral_band`, `period.day`, `period.week`, `period.month`, `period.year`, `period.reference`, `no_reference`, `insufficient_data`) are present in every language JSON file in `src/translations/`.

- **FR-903-NH**: Integration with `SemanticOutcome` (FR-903-W / FR-903-Q): `insufficient_data` outcome MUST map to `text_summary.insufficient_data`; `neutral`/`similar` MUST map to `text_summary.{entityKind}.similar` (with `generic` fallback); `positive`/`negative` MUST map to `higher`/`lower` per entity kind polarity consistent with FR-903-Q.

- **FR-903-NI**: `text_summary.period.{stepKind}` phrases MUST be grammatically correct when placed after a comparative word (e.g. "higher than…"). Translators MUST be informed of this positional context via a `CONTEXT.md` file or inline comments in the JSON translation files (see `905-localization-formatting`).

- **FR-903-NJ (Release documentation)**: For this feature set, user-visible narrative and i18n changes MUST be recorded in **`CHANGELOG.md`** under the release semver that matches the **published git tag** (see **Documentation & release** above). Because **`CardConfig`** and YAML surface are unchanged, **`README.md`**, **`README-advanced.md`**, and **`wiki-publish/`** MUST be updated only where existing prose describes comparison narrative, presets/`time_window.step`, billing offsets, or translator workflows — so user expectations stay aligned with the new step-based copy and key schema (domain **`907-docs-product-knowledge`**).

### Risks (Narrative Engine)

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R-N1 | Incomplete translation migration — missing `generic.*` blocks render | High | High | Unit test asserting mandatory keys for every language JSON at `npm test` (FR-903-NG) |
| R-N2 | Conflict with 903 v1.1.0 keys in different structure than new schema | Medium | Medium | Audit JSON files before implementation; before/after mapping in `data-model.md` |
| R-N3 | Missing `hasTranslationKey()` utility — fallback chain requires key-existence check | Medium | Low | Verify `getRawTemplate()` in `localize.ts`; add utility if absent before FR-903-NE |
| R-N4 | Grammatical regression — `period.*` phrases without positional context | Low (EN/PL/DE known) | High for new languages | Document positional context in `CONTEXT.md` or JSON comments (FR-903-NI) |
| R-N5 | Tests asserting on `*_mom` keys break when keys are removed | High | Low | Update `cumulative-comparison-chart-localization.test.ts` and `localize-dictionary-loading.test.ts` before key removal |
| R-N6 | `SemanticOutcome → trend` mapping error for `positive`/`negative` per entity kind | Medium | High | Explicit mapping table in `computeNarrativeKey()`, covered by integration tests |

### Documentation & release (`907-docs-product-knowledge`)

- **CHANGELOG (`CHANGELOG.md`)**: Any change that is **user-visible** (copy, narrative, icons, chart semantics, i18n keys, error states) MUST ship with a **changelog entry** under the release section whose heading matches the **semver git tag** published for that release (e.g. continuation under **`[1.1.0]`** if the change is included in that tagged line, or a **`[1.x.y]`** section for the next tag if the change is released separately — the heading MUST match the tag users install from the Marketplace (HACS on HA versions before 2026.11)).
- **`README.md`**, **`README-advanced.md`**, **`wiki-publish/`**: MUST be updated **in addition** to the changelog when the change affects **how users configure or operate the card** — for example new or renamed YAML keys, editor fields, defaults, troubleshooting, or any behavior that contradicts or extends what those documents currently promise. Purely internal refactors with no user-visible delta are exempt.

### Non-Goals (Narrative Engine)

- Adding `entity_type` as a new YAML field — `interpretationToEntityKind` maps from the existing `interpretation` field; `CardConfig` is unchanged.
- Adding `text_summary.period.quarter` — `step: 3M` maps to `"reference"` in this iteration.
- Changing `computeTextSummary()` or `computeInterpretationSemantics()` beyond the rendering and key layers.
- Touching Forecast | Total copy (FR-903-U remains in force).

### Success Criteria (Narrative Engine)

- **SC-903-N1**: All existing automated tests pass after migration; zero regressions for configurations that already worked correctly (standard MoM, YoY presets without offset).
- **SC-903-N2**: Users with `offset`-based billing cycles see period-correct copy in 100% of unit test scenarios covering EC-N1 through EC-N5.
- **SC-903-N3**: A new language bootstrapped with only 11 mandatory keys renders without error, verified by automated test loading a minimal-key JSON.
- **SC-903-N4**: Adding a new entity kind requires changes to exactly 2 artifacts (mapping function + translation files) with zero render-logic changes, verified by code review checklist.
- **SC-903-N5**: All risk items R-N1 through R-N6 mitigated or explicitly accepted before first release, with corresponding test coverage or migration notes.
- **SC-903-N6**: Before tagging a release that includes this work, `CHANGELOG.md` reflects the user-visible delta under the correct **`[x.y.z]`** heading (matching the git tag), and any affected user-guide sections in `README.md`, `README-advanced.md`, or `wiki-publish/` are updated per **FR-903-NJ**.
