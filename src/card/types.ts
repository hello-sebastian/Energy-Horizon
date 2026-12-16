import type { ForcePrefix } from '../utils/unit-scaler';

export { MAX_POINTS_PER_SERIES } from "./axis/point-cap";

export type ComparisonMode =
  | "year_over_year"
  | "month_over_year"
  | "month_over_month"
  | "custom";

export type TimeAnchor =
  | "start_of_year"
  | "start_of_month"
  | "start_of_week"
  | "start_of_day"
  | "start_of_hour"
  | "now";

export type WindowAggregation = "day" | "week" | "month" | "hour";

export type WindowRole = "current" | "reference" | "context";

/** YAML `interpretation` — semantic polarity for narrative + chart delta (903). */
export type InterpretationMode = "consumption" | "production";

/** Outcome for narrative icon + chart delta segment (903). */
export type SemanticOutcome =
  | "positive"
  | "negative"
  | "neutral"
  | "insufficient_data";

export interface TimeWindowYaml {
  anchor?: TimeAnchor;
  offset?: string;
  duration?: string;
  step?: string;
  count?: number;
  aggregation?: WindowAggregation;
}

/** Merged preset + YAML before validation / resolution. */
export interface MergedTimeWindowConfig {
  anchor?: TimeAnchor;
  offset?: string;
  duration?: string;
  step?: string;
  count?: number;
  aggregation?: WindowAggregation;
  currentEndIsNow?: boolean;
  referenceFullPeriod?: boolean;
  periodOffsetYears?: number;
  comparisonMode?: ComparisonMode;
}

export interface ResolvedWindow {
  index: number;
  id: string;
  role: WindowRole;
  start: Date;
  end: Date;
  aggregation: WindowAggregation;
}

export interface CardConfig {
  type: string;
  entity: string;
  title?: string;
  show_title?: boolean;
  icon?: string;
  show_icon?: boolean;
  /** YAML key `comparison_preset`; set by card if omitted (defaults to `year_over_year`). */
  comparison_preset: ComparisonMode;
  aggregation?: WindowAggregation;
  period_offset?: number;
  time_window?: TimeWindowYaml;
  show_forecast?: boolean;
  /** Alias for `show_forecast` (same meaning). Prefer `show_forecast` in docs. */
  forecast?: boolean;
  /**
   * How gap-filled buckets (issue #87 carry-forward fill) affect the forecast
   * (FR-901-C/D): `"zero"` (default) counts them toward `completedBuckets`/
   * `pct` (activation + confidence bands); `"ignore"` excludes them (pre-#87
   * math). Set by the card when omitted or invalid → `"zero"`.
   */
  forecast_gap_handling?: "zero" | "ignore";
  precision?: number;
  debug?: boolean;
  language?: string;
  number_format?: "comma" | "decimal" | "language" | "system";
  fill_current?: boolean;
  fill_reference?: boolean;
  fill_current_opacity?: number;
  fill_reference_opacity?: number;
  /** Vertical gradient fill for the current series: full `fill_current_opacity` at the top, fading to 0 at the bottom. Default `true`; `false` = solid fill. */
  fill_current_gradient?: boolean;
  /** Vertical gradient fill for the reference series (same behavior as `fill_current_gradient`). */
  fill_reference_gradient?: boolean;
  /**
   * Current-series paint color (line, fill, swatch). Hex/rgb/names; `var(--accent-color)` etc.
   * (resolved on the card host); aliases `ha-accent`, `ha-primary-accent`, `ha-primary`.
   * When omitted: CSS `--eh-series-current` (default `#119894`, Figma brand) on `:host`.
   */
  primary_color?: string;
  /**
   * If true, missing (null) slots are "visually connected" using an interpolated dashed
   * overlay series. If false, the chart keeps actual gaps for null slots.
   */
  connect_nulls?: boolean;
  /**
   * When true (the default), buckets whose increment is zero render as gaps
   * (dashed carrier line, no fill) — independent of `connect_nulls`, which
   * only governs null slots. Set `false` to keep zero-increment buckets as
   * solid data (pre-refine rendering).
   */
  zero_increment_as_gap?: boolean;
  /** When omitted or false, the chart legend is hidden. Set to true to show it. */
  show_legend?: boolean;
  /**
   * Time-window preview controls bar (back/forward/reset + the preview
   * indication): shown in every context unless explicitly `false`. When
   * `false` the bar is not rendered at all — no buttons, no reserved space
   * (909 FR-027).
   */
  show_preview_controls?: boolean;
  /**
   * Figma **Data series info** — current vs reference “to today” panel (`.ebc-section--comparison`).
   * Omitted or not `false` → shown when summary data exists.
   */
  show_comparison_summary?: boolean;
  /**
   * Figma **Surface Container** — Forecast | Total panel (`.ebc-section--forecast-total`).
   * Omitted or not `false` → shown when forecast data is available and not in
   * single-window mode. Independent of `show_forecast` (which controls only the
   * forecast line on the chart).
   */
  show_forecast_total_panel?: boolean;
  /**
   * Figma **Inteligent comment** — narrative + trend icon (`.ebc-section--comment`).
   * Omitted or not `false` → shown when narrative content exists.
   */
  show_narrative_comment?: boolean;
  /**
   * Optional Luxon format string for X-axis tick labels (Home Assistant time zone).
   * When set, adaptive boundary labels are disabled.
   */
  x_axis_format?: string;
  /**
   * Optional Luxon format for the chart tooltip header (overrides aggregation-based matrix).
   */
  tooltip_format?: string;
  /**
   * SI unit scaling: `auto` (default when omitted), `none`, or a forced prefix (`k`, `M`, …).
   */
  force_prefix?: ForcePrefix;
  /**
   * Consumption vs production semantics for comparison narrative + chart delta only.
   * Set by `setConfig` when omitted or invalid → `consumption`.
   */
  interpretation?: InterpretationMode;
  /**
   * Neutral band half-width in percentage points (same signed % as delta chip).
   * Set by `setConfig` when invalid → `2`.
   */
  neutral_threshold?: number;
  /**
   * @deprecated Use `neutral_threshold`. Legacy alias still accepted for
   * backward compatibility; `neutral_threshold` wins when both are present.
   * Support will be removed in a future release.
   */
  neutral_interpretation?: number;
}

/**
 * Raw Lovelace config before normalization in the card's `setConfig`.
 * Prefer `comparison_preset`; deprecated `comparison_mode` is still accepted.
 */
export type CardConfigInput = Omit<CardConfig, "comparison_preset"> & {
  comparison_preset?: ComparisonMode;
  /** @deprecated Use `comparison_preset`. */
  comparison_mode?: ComparisonMode;
  /** Raw YAML may use any string; normalized in `setConfig`. */
  interpretation?: InterpretationMode | string;
  neutral_threshold?: number;
  /** @deprecated Use `neutral_threshold`. */
  neutral_interpretation?: number;
};

/** Resolves YAML `comparison_preset` vs legacy `comparison_mode` (non-empty wins; else `year_over_year`). */
export function resolveComparisonPreset(
  raw: Pick<CardConfigInput, "comparison_preset" | "comparison_mode">
): ComparisonMode {
  const presetNew =
    raw.comparison_preset != null &&
    String(raw.comparison_preset).trim() !== ""
      ? raw.comparison_preset
      : undefined;
  const presetLegacy =
    raw.comparison_mode != null && String(raw.comparison_mode).trim() !== ""
      ? raw.comparison_mode
      : undefined;
  return presetNew ?? presetLegacy ?? "year_over_year";
}

export interface ComparisonPeriod {
  current_start: Date;
  current_end: Date;
  reference_start: Date;
  reference_end: Date;
  aggregation: WindowAggregation;
  time_zone: string;
}

export interface LtsStatisticsQuery {
  type: "recorder/statistics_during_period";
  start_time: string;
  end_time: string;
  statistic_ids: string[];
  period?: "5minute" | "hour" | "day" | "week" | "month";
  units?: string;
}

export interface LtsStatisticPoint {
  /** ISO-8601 string or epoch milliseconds — HA has returned both across versions. */
  start: string | number;
  mean?: number;
  /** Minimum reading observed in the bucket (state_class: measurement). */
  min?: number;
  /** Maximum reading observed in the bucket (state_class: measurement). */
  max?: number;
  sum?: number;
  state?: number;
  change?: number;
  unit_of_measurement?: string;
}

export interface LtsStatisticsResponse {
  results: Record<string, LtsStatisticPoint[]>;
}

export interface TimeSeriesPoint {
  timestamp: number;
  value: number;
  rawValue?: number;
  label?: string;
  /**
   * Provenance (issue #87, solution (d), D2): `true` when the point was
   * produced by the data-layer carry-forward fill (`gap-fill.ts`) — `rawValue`
   * 0, cumulative held flat. Absent/`false` = real LTS data.
   */
  filled?: boolean;
  /**
   * Provenance (refine: zero-increment-as-gap): `true` when the point is REAL
   * LTS data whose increment is zero (`change: 0`, `max - min === 0`, or
   * `state === 0`) — the value is kept as data; only the rendering may treat
   * the slot as a gap. Independent of `filled`: a zero-increment point is
   * never a carry-forward fill, and a filled point is never zero-increment.
   */
  zeroIncrement?: boolean;
}

export interface CumulativeSeries {
  points: TimeSeriesPoint[];
  unit: string;
  periodLabel: string;
  total: number;
}

export interface ComparisonSeries {
  current: CumulativeSeries;
  reference?: CumulativeSeries;
  /** Windows with index ≥ 2 — visual only (FR-008). */
  context?: CumulativeSeries[];
  aggregation: WindowAggregation;
  time_zone: string;
}

export interface SummaryStats {
  current_cumulative: number;
  reference_cumulative?: number;
  difference?: number;
  differencePercent?: number;
  unit: string;
}

export type Trend = "higher" | "lower" | "similar" | "unknown";

export interface TextSummary {
  trend: Trend;
  diffValue?: number;
  unit: string;
}

export interface ForecastStats {
  enabled: boolean;
  forecast_total?: number;
  /**
   * Total energy (or entity quantity) over the **entire** reference LTS window — sum of
   * per-bucket `rawValue` increments (Figma **Total** / §1.3). Not the aligned
   * “to today” value from the first comparison panel.
   */
  reference_total?: number;
  confidence: "low" | "medium" | "high";
  /** True when rawTrend is strictly below 0.3 or strictly above 3.3 (anomalous reference year). */
  anomalousReference?: boolean;
  unit: string;
  /**
   * Reason why the forecast is disabled (present only when `enabled` is `false`).
   * Used by the UI to display a specific warning-bar message.
   */
  disabledReason?:
    | "insufficient_buckets"
    | "below_percent_threshold"
    | "no_reference"
    | "no_split"
    | "zero_reference_in_range"
    | "invalid_period";
}

/** Single source for chart axis + forecast denominator after `buildChartTimeline` (006). */
export interface ChartTimeContext {
  timeline: number[];
  alignStartsMs: number[];
  forecastPeriodBuckets: number;
  tailLabelFromIndex: number;
}

export interface LoadingState {
  status: "loading";
}

export interface ErrorState {
  status: "error";
  /** Localized message key (or plain message) shown in the error alert. */
  errorMessage: string;
  /** Variables for `errorMessage` translation (e.g. `max` for too-many-windows). */
  errorParams?: Record<string, string | number>;
}

export interface NoDataState {
  status: "no-data";
}

/**
 * Transient time-window preview (909): the display snapshot captured for the
 * active shift. `shift` is always present; `series`, `windows`, and
 * `chartTime` are present when the preview load produced a shifted display
 * (a preview with no data carries the windows + timeline but no series, so
 * the standard no-data indication can be overlaid — 909 FR-013).
 */
export interface PreviewSnapshot {
  /** Active shift in nominal window widths (negative = earlier period; never positive, FR-003). */
  shift: number;
  /** The shifted current + shifted reference cumulative series pair (unit-scaled). */
  series?: ComparisonSeries;
  /**
   * The shifted window set (current + reference, max 2) resolved for the
   * active shift. Used to derive the preview period label and the preview
   * chart timeline.
   */
  windows?: ResolvedWindow[];
  /**
   * The chart timeline built from the shifted windows (`windows`), so the
   * preview series align to the shifted axis.
   */
  chartTime?: ChartTimeContext;
}

export interface ReadyState {
  status: "ready";
  comparisonSeries: ComparisonSeries;
  summary: SummaryStats;
  forecast: ForecastStats;
  textSummary: TextSummary;
  period: ComparisonPeriod;
  resolvedWindows: ResolvedWindow[];
  mergedTimeWindow: MergedTimeWindowConfig;
  chartTime: ChartTimeContext;
  /**
   * Transient time-window preview (909): the snapshot for the active shift.
   * The element field `previewShift` is the live source of the shift; the
   * snapshot in state is what `render()`/`updated()` branch on. Always
   * present on states built by the production path (`{shift: 0}` with
   * `undefined` members at the default); absent on the demo and picker
   * paths (key-presence semantics pinned by the R1 baseline).
   */
  preview?: PreviewSnapshot;
}

/**
 * Card state as a discriminated union (911/TD-11, FR-011): the invariants
 * "ready implies the chart's data is present" and "preview fields exist only
 * while a preview is active" are enforced by the compiler (assessment
 * `.specify/assessments/cardstate-union/`).
 */
export type CardState =
  | LoadingState
  | ErrorState
  | NoDataState
  | ReadyState;

/** Theme colors read from the card host via `getComputedStyle` (US-7 / T020). */
export interface ChartThemeResolved {
  seriesCurrent: string;
  seriesReference: string;
  referenceDotBorder: string;
  grid: string;
  primaryText: string;
  /** Secondary axis / caption text (e.g. X-axis edge ticks per Figma). */
  secondaryText: string;
  tooltipBackground: string;
  tooltipBorder: string;
  /** Full-height “today” guide line (subtle; not the delta segment). */
  todayFullHeightLine: string;
  trendHigher: string;
  trendLower: string;
  trendSimilar: string;
  trendUnknown: string;
  /** Non-judgment / insufficient comparison delta color (903). */
  trendMuted: string;
  /** Preview shifted-current series color — the theme's primary text tone, the dominant preview line (909 US3, FR-018). */
  previewCurrent: string;
  /** Preview shifted-reference series color — the theme's disabled text tone, rendered at a reduced line opacity (909 US3, FR-018). */
  previewReference: string;
}

export interface ChartRendererConfig {
  primaryColor: string;
  fillCurrent: boolean;
  fillReference: boolean;
  fillCurrentOpacity: number;
  fillReferenceOpacity: number;
  /** Vertical gradient fill for the current series (top = `fillCurrentOpacity`, bottom = 0); when `false` the fill is solid per `fillCurrent`. */
  fillCurrentGradient: boolean;
  /** Vertical gradient fill for the reference series (top = `fillReferenceOpacity`, bottom = 0); when `false` the fill is solid per `fillReference`. */
  fillReferenceGradient: boolean;
  /**
   * Controls whether we generate the dashed interpolation overlay across null gaps.
   * (Solid series always keeps null gaps as gaps.)
   */
  connectNulls: boolean;
  /**
   * Zero-increment gap styling (refine: zero-increment-as-gap): when `true`,
   * slots whose points are all zero-increment (`zeroIncrement: true`) render
   * as gaps — solid series nulls them, a same-name dashed carrier (no fill)
   * holds them — independent of `connectNulls`. Omitted/`false` = off; the
   * YAML mapping defaults it to `true` (`zero_increment_as_gap ?? true`).
   */
  zeroIncrementAsGap?: boolean;
  /** When false, the chart legend is not displayed (default YAML behavior). */
  showLegend: boolean;
  comparisonMode: ComparisonMode;
  language: string;
  numberLocale: string;
  precision: number;
  forecastLabel: string;
  showForecast: boolean;
  /**
   * When `false`, hides the reference comparison line. When omitted or `true`, the line is shown
   * if reference values exist (non-null slots).
   */
  showReferenceComparison?: boolean;
  forecastTotal?: number;
  unit: string;
  periodLabel: string;
  /** Timestamp of reference period start (for aligning reference series on timeline). */
  referencePeriodStart?: number;
  /**
   * Start timestamps for each plotted window (current, reference, …context), used to align
   * series on the shared timeline (same order as `ComparisonSeries` layers).
   */
  windowAlignStartsMs?: number[];
  /** True when only one logical window — hides reference-only UI (FR-015). */
  singleWindowMode?: boolean;
  /** X-axis tick label strategy. */
  xAxisMode?: "adaptive" | "forced";
  /** Luxon pattern when `xAxisMode === 'forced'`. */
  xAxisFormatPattern?: string;
  /** BCP-47 locale for axis `Intl` / Luxon. */
  xAxisLabelLocale?: string;
  /** HA `locale.time_format` → `true`/`false`; `undefined` = locale default. */
  hour12?: boolean;
  /** Home Assistant `time_zone` (IANA) for tick timestamps. */
  haTimeZone?: string;
  /**
   * First X-axis category index that uses FR-B tail labeling (axis longer than current window).
   */
  tailLabelFromIndex?: number;
  /** Resolved current window bounds (ms) for FR-G carry-forward and slot checks. */
  currentWindowStartMs?: number;
  currentWindowEndMs?: number;
  /** Aggregation driving adaptive label density. */
  primaryAggregation?: WindowAggregation;
  /** Shared chart timeline (ms); tick index maps to this array. */
  fullTimeline?: number[];
  /** Merged `duration` in ms; used for tooltip hour + multi-day disambiguation. */
  mergedDurationMs?: number;
  /** Luxon pattern from `tooltip_format` when set. */
  tooltipFormatPattern?: string;
  /** When set, chart uses these instead of calling `getComputedStyle` on the container. */
  chartTheme?: ChartThemeResolved;
  /** Consumption trend vs reference — legacy fallback when `chartSemanticOutcome` is unset. */
  chartTrend?: Trend;
  /** Interpretation semantics for delta-at-today segment color (903). */
  chartSemanticOutcome?: SemanticOutcome;
  /**
   * Multi-window comparison: omit calendar year on default X-axis / tooltip (YoY, MoY).
   * Forced `x_axis_format` / `tooltip_format` overrides adaptive behavior.
   */
  comparisonAxisOmitYear?: boolean;
  /**
   * Multi-window comparison: show day-of-month only for `day` aggregation (MoM).
   */
  comparisonAxisDayOfMonthOnly?: boolean;
  /**
   * Transient time-window preview (909): `true` while `previewShift < 0`. Tells the renderer
   * to draw the shifted preview series (primary text tone current + disabled text tone
   * reference at reduced line opacity) and hide the live series (FR-018/FR-019).
   */
  previewMode?: boolean;
  /**
   * Transient time-window preview (909): the shifted series pair to draw — current in the
   * theme's primary text tone, reference in the disabled text tone at reduced line opacity
   * (FR-018). Present only while `previewMode` is true.
   */
  previewSeries?: ComparisonSeries;
}

