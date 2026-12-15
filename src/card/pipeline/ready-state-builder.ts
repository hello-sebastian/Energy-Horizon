/**
 * Ready-state pipeline (911/TD-2, FR-002): the single pure implementation of
 * the series → ready-`CardState` transform shared by the three element paths
 * (`_loadData`, `_buildDemoState`, `_firePickerRealDataQuery`).
 *
 * Zero Lit/DOM (pattern: `src/card/time-windows/`). The element keeps only
 * orchestration concerns — load generation, the preview-loading flag, entity
 * unit lookup, debug logging, the point-cap error state — and ends each path
 * with a single `buildReadyState(...)` call.
 *
 * Behavior preservation (FR-019): every transform here is a verbatim move of
 * pre-refactor element code; per-path differences ride on
 * {@link ReadyStateOptions} (assessment `.specify/assessments/ready-state-builder/`).
 * Pinned by `tests/integration/pipeline-characterization.test.ts` (R1 baseline)
 * and `tests/unit/ready-state-builder.test.ts`.
 */
import type {
  CardState,
  ChartTimeContext,
  ComparisonSeries,
  CumulativeSeries,
  MergedTimeWindowConfig,
  ReadyState,
  ResolvedWindow,
  WindowAggregation
} from "../types";
import type { LocalizeFunction, ResolvedLocale } from "../localize";
import {
  buildChartTimeline,
  buildTimelineSlots,
  firstTailAxisLabelIndex
} from "../timeline";
import {
  computeForecast,
  computeSummary,
  computeTextSummary
} from "../ha-api";
import { fillGapsCarryForward } from "./gap-fill";
import { pickAutoAggregation } from "../axis";
import {
  comparisonPeriodFromResolvedWindows,
  durationToMillis,
  parseDurationToken,
  resolveTimeWindows
} from "../time-windows";
import {
  applyUnitScalingToSeries,
  type ForcePrefix
} from "../../utils/unit-scaler";

/**
 * The `buildChartTimeline` output (structural): the chart axis timeline plus
 * the window-start alignment and forecast-denominator inputs consumed by the
 * numeric pipeline.
 */
export interface ChartTimeline {
  timeline: number[];
  alignStartsMs: number[];
  forecastPeriodBuckets: number;
}

/**
 * Per-path parameters for {@link buildReadyState} (assessment decision.md R2).
 *
 * - `rawUnit` — the pre-scaling unit of the series; drives SI prefix selection.
 * - `patchUnit` — the unit patched onto empty summary/forecast units after the
 *   pipeline; defaults to `rawUnit` (production and demo paths). The picker
 *   path passes its (possibly empty) entity unit explicitly because its
 *   scaling unit can fall back to the series' own unit while the patch must
 *   stay the entity unit.
 * - `forcePrefix` — the card-config `force_prefix`; `undefined` = automatic.
 * - `preview` — when present, the returned state carries the `preview`
 *   snapshot (a `PreviewSnapshot` wrapping the four 909 preview fields).
 *   The production path always passes it (with `undefined` members at
 *   shift 0); the demo and picker paths omit it, so their states have no
 *   preview key at all (key-presence semantics pinned by the R1 baseline).
 */
export interface ReadyStateOptions {
  rawUnit: string;
  /**
   * The load instant (issue #87 solution (d)): `comparisonMoment =
   * min(now, endOfWindow0)` — the slot the panel anchor reads and the fill
   * range extends to. Required: every path has an instant in scope (the
   * picker's real-data upgrade threads its session's `now`, never a fresh
   * `new Date()`, so the swap stays axis-identical with the demo state).
   */
  now: Date;
  /**
   * Forecast gap handling (issue #87, FR-901-C/D): `"zero"` (default) counts
   * carry-forward-filled buckets toward the forecast; `"ignore"` excludes them
   * (pre-#87 math). Threaded from the `forecast_gap_handling` config key (T-014).
   */
  forecastGapHandling?: "zero" | "ignore";
  patchUnit?: string;
  forcePrefix?: ForcePrefix;
  preview?: {
    shift: number;
    series?: ComparisonSeries;
    windows?: ResolvedWindow[];
    chartTime?: ChartTimeContext;
  };
}

/**
 * Shared pipeline prelude (assessment duplication #1/#2): copy the merged
 * config, apply the auto-aggregation fallback (`aggregation === undefined` →
 * `pickAutoAggregation(duration)`), resolve the time windows (24 max) and
 * build the chart timeline.
 */
export function resolveChartBase(
  mergedInput: MergedTimeWindowConfig,
  now: Date,
  timeZone: string
): { merged: MergedTimeWindowConfig; windows: ResolvedWindow[]; chartTime: ChartTimeline } {
  const merged: MergedTimeWindowConfig = { ...mergedInput };
  if (merged.aggregation === undefined) {
    const dur = parseDurationToken(merged.duration ?? "1y");
    const durationMs = dur ? durationToMillis(dur) : 0;
    merged.aggregation = pickAutoAggregation(durationMs);
  }
  const windows = resolveTimeWindows(
    merged,
    now,
    timeZone,
    24,
    merged.aggregation ?? "day"
  );
  const chartTime = buildChartTimeline(windows, timeZone);
  return { merged, windows, chartTime };
}

/**
 * Chart-time context: the `buildChartTimeline` output plus the tail-label
 * rule (assessment duplication #2). Single implementation — previously
 * duplicated in all three pipeline paths with the `windows.length >= 2` guard.
 */
export function chartTimeContext(
  windows: ResolvedWindow[],
  chartTime: ChartTimeline
): ChartTimeContext {
  const firstAlignStart = chartTime.alignStartsMs[0];
  const firstWindow = windows[0];
  const tailLabelFromIndex =
    windows.length >= 2 && firstAlignStart != null && firstWindow
      ? firstTailAxisLabelIndex(
          chartTime.timeline,
          firstAlignStart,
          firstWindow.end
        )
      : chartTime.timeline.length;
  return {
    timeline: chartTime.timeline,
    alignStartsMs: chartTime.alignStartsMs,
    forecastPeriodBuckets: chartTime.forecastPeriodBuckets,
    tailLabelFromIndex
  };
}

/**
 * Assembles the comparison series from the per-window mapped series list:
 * entity-unit patching (`withUnit`), the reference series (window index 1),
 * context series (window index ≥ 2), and the series' aggregation / time zone.
 * Verbatim move of the `_loadData` assembly block.
 *
 * @throws {Error} when the current series (index 0) is missing. Callers must
 *   handle the no-data state before calling — the element does.
 */
export function assembleComparisonSeries(
  seriesList: (CumulativeSeries | undefined)[],
  windows: ResolvedWindow[],
  aggregation: WindowAggregation,
  timeZone: string,
  entityUnit: string
): ComparisonSeries {
  const withUnit = (c: CumulativeSeries): CumulativeSeries =>
    entityUnit ? { ...c, unit: c.unit || entityUnit } : c;

  const current = seriesList[0];
  if (!current) {
    throw new Error(
      "assembleComparisonSeries requires the current series (index 0)"
    );
  }

  const reference = windows.length > 1 ? seriesList[1] : undefined;
  const context =
    windows.length > 2
      ? seriesList
          .slice(2)
          .filter((c): c is CumulativeSeries => c != null)
          .map(withUnit)
      : undefined;

  return {
    current: withUnit(current),
    reference: reference != null ? withUnit(reference) : undefined,
    ...(context && context.length > 0 ? { context } : {}),
    aggregation,
    time_zone: timeZone
  };
}

/**
 * The single ready-state pipeline (TD-2 / FR-002): gap fill → unit scaling →
 * `computeSummary` → `computeForecast` → unit patching → `computeTextSummary`
 * → comparison period → state assembly, for **every** state variant the paths
 * can produce — no happy-path-only builder:
 *
 * - `series === null` → the bare `{ status: "no-data" }` state
 * - ready with/without a reference series (single-window vs multi-window)
 * - ready with/without context series (window index ≥ 2)
 * - forecast enabled/disabled (the `computeForecast` guards)
 * - preview snapshots via `opts.preview` (shift 0 default vs shifted)
 *
 * Pure: no Lit/DOM, no `this`, no I/O. `localize` is part of the FR-002
 * signature; the numeric pipeline is language-neutral, so it is unused here.
 */
export function buildReadyState(
  series: ComparisonSeries | null,
  windows: ResolvedWindow[],
  merged: MergedTimeWindowConfig,
  chartTime: ChartTimeline,
  resolved: ResolvedLocale,
  localize: LocalizeFunction,
  opts: ReadyStateOptions
): CardState {
  if (!series) {
    return { status: "no-data" };
  }

  const ctx = chartTimeContext(windows, chartTime);

  // Window-start alignment offset (current − reference). Correct even when the
  // current series starts late (leading zero/missing buckets); the chart
  // already aligns by these window starts, so the numeric pipeline matches the
  // visual one.
  const alignStart0 = chartTime.alignStartsMs[0];
  const alignStart1 = chartTime.alignStartsMs[1];
  const alignOffsetMs =
    alignStart0 != null && alignStart1 != null
      ? alignStart0 - alignStart1
      : undefined;

  // Issue #87 (solution (d)): one comparison moment — min(now, endOfWindow0) —
  // the open bucket the panel anchor reads and the fill range extends to.
  const window0EndMs = windows[0]?.end.getTime() ?? opts.now.getTime();
  const comparisonMomentMs = Math.min(opts.now.getTime(), window0EndMs);

  // Data-layer carry-forward fill (brief §4.1/§4.2): closes interior LTS
  // holes and the open bucket up to the comparison moment, BEFORE unit
  // scaling (scaling spreads the `filled` flag through; 0 × factor = 0 —
  // brief §12-Q2). Empty windows → empty timeline → the fill no-ops.
  const filledSeries: ComparisonSeries = {
    ...series,
    current: {
      ...series.current,
      points: fillGapsCarryForward(
        series.current.points,
        chartTime.timeline,
        comparisonMomentMs,
        window0EndMs
      )
    }
  };

  const scaledSeries = applyUnitScalingToSeries(filledSeries, opts.rawUnit, {
    force_prefix: opts.forcePrefix
  });

  // The anchor inputs the containment read needs (decision D1): the shared
  // bucket-boundary source, the comparison moment, and the reference window's
  // align start. A single window has no reference series, so the anchor is
  // inert there (computeSummary skips the reference read).
  const anchor =
    alignStart1 != null
      ? {
          timeline: chartTime.timeline,
          comparisonMomentMs,
          referenceAlignStartMs: alignStart1
        }
      : undefined;

  const summary = computeSummary(scaledSeries, alignOffsetMs, anchor);
  const forecast = computeForecast(
    scaledSeries,
    chartTime.forecastPeriodBuckets,
    alignOffsetMs,
    opts.forecastGapHandling
  );

  const patchUnit = opts.patchUnit ?? opts.rawUnit;
  if (!summary.unit && patchUnit) {
    summary.unit = patchUnit;
  }
  if (forecast && !forecast.unit && patchUnit) {
    forecast.unit = patchUnit;
  }

  const textSummary = computeTextSummary(summary);

  const period = comparisonPeriodFromResolvedWindows(
    windows,
    resolved.timeZone,
    merged.aggregation ?? "day"
  );

  const state: ReadyState = {
    status: "ready",
    comparisonSeries: scaledSeries,
    summary,
    forecast,
    textSummary,
    period,
    resolvedWindows: windows,
    mergedTimeWindow: merged,
    chartTime: ctx
  };
  if (opts.preview) {
    // Preview parity (brief §4.4): the shifted snapshot carries the same
    // fill, on a grid derived from the PREVIEW window — not the preview
    // chartTime axis (which spans the reference window). The preview series
    // is already unit-scaled upstream, so the fill runs as-is (the `filled`
    // flag survives; 0 × factor = 0).
    let previewSeries = opts.preview.series;
    const previewWindow0 = opts.preview.windows?.[0];
    if (previewSeries && previewWindow0) {
      previewSeries = {
        ...previewSeries,
        current: {
          ...previewSeries.current,
          points: fillGapsCarryForward(
            previewSeries.current.points,
            buildTimelineSlots(
              previewWindow0.start,
              previewWindow0.end,
              previewWindow0.aggregation,
              resolved.timeZone
            ),
            Math.min(opts.now.getTime(), previewWindow0.end.getTime()),
            previewWindow0.end.getTime()
          )
        }
      };
    }
    state.preview = {
      shift: opts.preview.shift,
      series: previewSeries,
      windows: opts.preview.windows,
      chartTime: opts.preview.chartTime
    };
  }
  return state;
}
