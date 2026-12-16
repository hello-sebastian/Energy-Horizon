// Modular ECharts imports (FR-014, FR-015)
import { init as echartsInit, use as echartsUse } from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkPointComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { ECharts } from 'echarts/core';
// 911/TD-5 (W3): all ECharts *type* imports come from the single canonical `shared`
// module so that `LineSeriesOption` matches the series type inside `EChartsOption`
// (the per-entry re-exports carry nominal `$1` aliases that don't line up).
import type {
  EChartsOption,
  LineSeriesOption,
  LinearGradientObject,
  MarkLineOption,
  MarkPointOption
} from 'echarts/types/dist/shared';

// 911/TD-5 (W3): the series arrays and their markLine/markPoint payloads are typed
// with the official ECharts option types (the TD-4 scoped `no-explicit-any` disable
// is removed as a result — 0× `any` in this file).
type MarkLineData = NonNullable<MarkLineOption['data']>;
type MarkPointData = NonNullable<MarkPointOption['data']>;
type TooltipAxisItem = { seriesName?: unknown; data?: unknown; value?: unknown };

import type { ComparisonAxisLabelHints } from './labels/comparison-label-hints';
import type {
  ComparisonSeries,
  ChartRendererConfig,
  ChartThemeResolved,
  TimeSeriesPoint
} from './types';
import {
  formatAdaptiveTickLabel,
  formatForcedTickLabel
} from './axis/axis-label-format';
import {
  carryForwardCurrentCumulativeAtNow,
  carryForwardNowSlotKey,
  findNowSlotIndexOnComparisonAxis
} from './timeline';
import { semanticResolvedLineColor, trendResolvedLineColor } from './trend-visual';
import { formatTooltipHeader } from './axis/tooltip-format';
import { findTimelineSlotContainingInstant } from './axis/now-marker-slot';
import {
  AXIS_TICK_LABEL_GAP_PX,
  GRID_BOTTOM_PX,
  X_AXIS_RICH_EDGE_METRICS,
  X_AXIS_RICH_TODAY_METRICS
} from './axis/x-axis-rich-styles';
import { isPaintableColor, resolveSeriesCurrentColor } from './series-color';

// Register modular ECharts components at module level (FR-016)
echartsUse([
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  CanvasRenderer
]);

/**
 * Minimum chart container height.
 * Set to accommodate a comfortable plot area even with the fixed `GRID_BOTTOM_PX` and a
 * single-row legend: 274 − 40 (legend+gap) − 38 (GRID_BOTTOM_PX) ≈ 196 px plot area.
 * Previously 240 px; increased when the dynamic `xAxisLabelMinHeightExtraPx` was removed.
 */
const CHART_MIN_HEIGHT_BASE_PX = 274;

/**
 * Legacy single-row legend vertical budget baked into the initial `grid.top` (32px).
 * Extra legend height beyond this adds to the container `min-height` so the plot area does not shrink.
 */
const LEGEND_BASELINE_PX = 32;

/** Space between the legend block and the grid (aligned with axis tick label gap). */
const LEGEND_BELOW_GAP_PX = 8;

/**
 * T031: fixed top inset when the legend view is missing or hidden.
 * Reduced from 32 (LEGEND_BASELINE_PX) to 16 so the distance from the bottom
 * of the chart-controls bar to the topmost grid line equals the 16px .content
 * gap above the bar (symmetric vertical rhythm).
 */
const GRID_TOP_FALLBACK_PX = 16;

/**
 * Escape `{`, `}`, `|` in user/locale strings embedded in ECharts `rich` `{style|text}` pieces
 * (fullwidth substitutes — stable across ECharts versions).
 */
export function escapeEchartsRichAxisPiece(text: string): string {
  return text
    .replace(/\|/g, '\uFF5C')
    .replace(/\{/g, '\uFF5B')
    .replace(/\}/g, '\uFF5D');
}

/**
 * Y-axis unit wrapping (bug: y-axis-label-clipping): when the number part of the
 * max tick is longer than this many characters (e.g. "10 000"), the unit moves to
 * a second, right-aligned line so the label width is capped at the number width.
 */
export const Y_AXIS_UNIT_WRAP_NUMBER_CHARS = 3;

/** Font used for Y-axis tick labels (ECharts default axis label typography). */
const Y_AXIS_LABEL_FONT_SIZE_PX = 12;
const Y_AXIS_LABEL_FONT = `${Y_AXIS_LABEL_FONT_SIZE_PX}px sans-serif`;

/**
 * FR-018 tone scale: fixed line-opacity de-emphasis for the preview
 * shifted-reference series. Its color stays the theme's disabled-text token;
 * the multiplier shifts the line toward the theme background — in both the
 * dark and the light scheme — keeping it clearly readable above the grid
 * lines (`--divider-color`). The leading shifted-current series keeps full
 * strength (no opacity), so the two preview lines form a consistent
 * lightness ramp: dominant → de-emphasized → grid.
 */
const PREVIEW_REFERENCE_LINE_OPACITY = 0.85;

let yAxisMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getYAxisMeasureContext(): CanvasRenderingContext2D | null {
  if (yAxisMeasureCtx !== undefined) return yAxisMeasureCtx;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = document.createElement('canvas').getContext('2d');
    if (ctx) ctx.font = Y_AXIS_LABEL_FONT;
  } catch {
    ctx = null;
  }
  yAxisMeasureCtx = ctx;
  return ctx;
}

/**
 * Pixel width of a Y-axis label line. Uses canvas `measureText` when a 2D context
 * is available; falls back to a 0.6em-per-character estimate in environments
 * without canvas (e.g. jsdom) so layout math stays deterministic in tests.
 */
export function measureYAxisLabelWidth(text: string): number {
  if (text === '') return 0;
  const ctx = getYAxisMeasureContext();
  if (ctx) return ctx.measureText(text).width;
  return text.length * 0.6 * Y_AXIS_LABEL_FONT_SIZE_PX;
}

/**
 * Build the Y-axis tick label for `value`. Only 0 / mid / max render text (all
 * other ticks return ''). The max tick carries the unit; when its number part is
 * longer than {@link Y_AXIS_UNIT_WRAP_NUMBER_CHARS} the unit moves to a second,
 * right-aligned line (rich text). `lines` are the individual text lines, used to
 * size `grid.left`.
 */
export function formatYAxisTickLabel(
  value: number,
  yMax: number,
  yMaxEps: number,
  numberFormatter: Intl.NumberFormat,
  unit: string
): { label: string; lines: string[] } {
  const vMid = yMax / 2;
  const tolMid = Math.max(yMax * 0.02, 1e-9);
  const isZero = Math.abs(value - 0) <= yMaxEps;
  const isMid = Math.abs(value - vMid) <= tolMid;
  const isMaxTick = Math.abs(value - yMax) <= yMaxEps;
  if (!isZero && !isMid && !isMaxTick) {
    return { label: '', lines: [] };
  }

  const formatted = numberFormatter.format(value);
  if (isMaxTick && unit) {
    if (formatted.length > Y_AXIS_UNIT_WRAP_NUMBER_CHARS) {
      return {
        label: `{yNum|${escapeEchartsRichAxisPiece(formatted)}}\n{yUnit|${escapeEchartsRichAxisPiece(unit)}}`,
        lines: [formatted, unit]
      };
    }
    const label = `${formatted} ${unit}`;
    return { label, lines: [label] };
  }
  return { label: formatted, lines: [formatted] };
}

/**
 * Map ECharts `trigger: 'axis'` tooltip params to a `fullTimeline` slot index (006).
 * Do not trust `dataIndex` from the first series: e.g. forecast has only two points and
 * `dataIndex` is 0 or 1 for most pointer positions.
 */
export function resolveTimelineSlotIndexFromAxisParams(
  items: unknown[],
  timelineLength: number,
  opts: { currentName: string; referenceName?: string }
): number {
  const maxIdx = Math.max(0, timelineLength - 1);
  if (timelineLength <= 0) {
    return 0;
  }
  const clamp = (i: number): number =>
    Math.min(Math.max(0, Math.round(Number(i))), maxIdx);

  const arr = Array.isArray(items) ? items : [];

  for (const raw of arr) {
    const p = raw as { axisValue?: unknown };
    const av = p?.axisValue;
    if (typeof av === 'number' && Number.isFinite(av)) {
      return clamp(av);
    }
    if (typeof av === 'string' && av.trim() !== '') {
      const n = Number(av);
      if (Number.isFinite(n)) {
        return clamp(n);
      }
    }
  }

  const xFromSeries = (seriesName: string): number | undefined => {
    for (const raw of arr) {
      const p = raw as {
        seriesName?: string;
        data?: unknown;
        value?: unknown;
      };
      if (p.seriesName !== seriesName) {
        continue;
      }
      const cand = p.data ?? p.value;
      if (Array.isArray(cand) && cand.length >= 1) {
        const x0 = cand[0];
        const x = typeof x0 === 'number' ? x0 : Number(x0);
        if (Number.isFinite(x)) {
          return clamp(x);
        }
      }
    }
    return undefined;
  };

  const fromCurrent = xFromSeries(opts.currentName);
  if (fromCurrent !== undefined) {
    return fromCurrent;
  }
  if (opts.referenceName) {
    const fromRef = xFromSeries(opts.referenceName);
    if (fromRef !== undefined) {
      return fromRef;
    }
  }

  const dataIndexForNamedSeries = (seriesName: string): number | undefined => {
    for (const raw of arr) {
      const p = raw as { seriesName?: string; dataIndex?: unknown };
      if (p.seriesName !== seriesName) {
        continue;
      }
      const di = p.dataIndex;
      if (typeof di === 'number' && Number.isFinite(di)) {
        return clamp(di);
      }
    }
    return undefined;
  };

  const diCur = dataIndexForNamedSeries(opts.currentName);
  if (diCur !== undefined) {
    return diCur;
  }
  if (opts.referenceName) {
    const diRef = dataIndexForNamedSeries(opts.referenceName);
    if (diRef !== undefined) {
      return diRef;
    }
  }

  const first = arr[0] as { dataIndex?: unknown } | undefined;
  const fallbackDi = first?.dataIndex;
  if (typeof fallbackDi === 'number' && Number.isFinite(fallbackDi)) {
    return clamp(fallbackDi);
  }

  return 0;
}

/**
 * Runtime-only ECharts APIs for legend layout sync (declared private on `ECharts` in typings, so we avoid intersecting with `ECharts`).
 */
type EChartsLayoutSyncApi = {
  getModel(): {
    getComponent(mainType: string, index?: number): { option?: { show?: boolean } } | undefined;
  };
  getViewOfComponentModel(componentModel: object):
    | { group?: { getBoundingRect(): { height: number } } }
    | undefined;
};

/** Internal type used for chart data points (currently unused, kept for reference) */
type _ChartPoint = { x: number; y: number | null };

/** Overlays an alpha value on a CSS color string (`#rgb`, `#rrggbb`, `rgb()`, `rgba()`); other strings pass through unchanged. */
function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(color);
  if (hex) {
    const alphaHex = Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0");
    return `#${hex[1]}${alphaHex}`;
  }
  const rgba = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/i.exec(color);
  if (rgba) {
    return `rgba(${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${alpha})`;
  }
  return color;
}

/**
 * Vertical fill gradient for series area styles: full `topAlpha` at the top of the
 * plot area, fading to 0 at the bottom (`global: false` — zrender applies the
 * coordinates relative to the series bounding box, per
 * `node_modules/zrender/lib/canvas/helper.js` `createLinearGradient`).
 */
function verticalFillGradient(color: string, topAlpha: number): LinearGradientObject {
  return {
    type: "linear",
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    global: false,
    colorStops: [
      { offset: 0, color: withAlpha(color, topAlpha) },
      { offset: 1, color: withAlpha(color, 0) }
    ]
  };
}

/**
 * EChartsRenderer: High-fidelity chart visualization using Apache ECharts.
 * Implements the same public interface as ChartRenderer (update/destroy).
 * Replaces chart.js with native ECharts features: markLine, markPoint, areaStyle.
 */
export class EChartsRenderer {
  private readonly container: HTMLElement;
  private instance: ECharts | undefined;
  private readonly resizeObserver: ResizeObserver;
  private lastHash: string | undefined;
  /**
   * Issue #80 fast path: the four `update()` inputs checked before any O(n)
   * work. `lastFastTimeline`/`lastFastSeries` are identity checks (stable
   * between loads); `lastFastCfgKey` is a value fingerprint of the config
   * plus a resolved-theme snapshot; `lastFastNowKey` tracks the carry-forward
   * "now" slot.
   */
  private lastFastSeries: ComparisonSeries | undefined;
  private lastFastTimeline: number[] | undefined;
  private lastFastCfgKey: string | undefined;
  private lastFastNowKey: number | undefined;
  /** Last applied values to avoid `finished` ↔ `setOption` feedback loops. */
  private lastSyncedGridTop: number | undefined;
  private lastSyncedMinHeightTotalPx: number | undefined;
  private readonly onLegendLayoutFinished: () => void;

  constructor(container: HTMLElement) {
    this.container = container;

    this.onLegendLayoutFinished = () => {
      this.syncLegendLayoutAfterPaint();
    };

    // Initialize ECharts instance
    this.instance = echartsInit(container);
    this.instance.on('finished', this.onLegendLayoutFinished);

    // Set up resize observer to handle container size changes
    this.resizeObserver = new ResizeObserver(() => {
      this.instance?.resize();
    });
    this.resizeObserver.observe(container);
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    this.instance?.off('finished', this.onLegendLayoutFinished);
    this.instance?.dispose();
    this.instance = undefined;
  }

  /**
   * After each full paint, measure the legend bounding box and align `grid.top` + container `min-height`
   * so multi-line legends do not overlap the series (see plan: legend layout sync).
   */
  private syncLegendLayoutAfterPaint(): void {
    const inst = this.instance;
    if (!inst) return;

    const ec = inst as unknown as EChartsLayoutSyncApi;
    let legendHeightPx = 0;
    let hasLegendLayout = false;

    try {
      const legendModel = ec.getModel().getComponent('legend', 0);
      if (legendModel?.option?.show !== false) {
        const legendView = ec.getViewOfComponentModel(legendModel as object);
        const h = legendView?.group?.getBoundingRect()?.height;
        if (typeof h === 'number' && Number.isFinite(h) && h > 0) {
          legendHeightPx = h;
          hasLegendLayout = true;
        }
      }
    } catch {
      hasLegendLayout = false;
    }

    const gridTopPx = hasLegendLayout
      ? Math.ceil(legendHeightPx) + LEGEND_BELOW_GAP_PX
      : GRID_TOP_FALLBACK_PX;

    const extraMinHeightPx = hasLegendLayout
      ? Math.max(0, legendHeightPx - LEGEND_BASELINE_PX)
      : 0;
    const minHeightTotalPx = CHART_MIN_HEIGHT_BASE_PX + extraMinHeightPx;

    const topDelta =
      this.lastSyncedGridTop === undefined
        ? Infinity
        : Math.abs(gridTopPx - this.lastSyncedGridTop);
    const heightDelta =
      this.lastSyncedMinHeightTotalPx === undefined
        ? Infinity
        : Math.abs(minHeightTotalPx - this.lastSyncedMinHeightTotalPx);

    if (topDelta <= 1 && heightDelta <= 1) {
      return;
    }

    if (hasLegendLayout && extraMinHeightPx > 0) {
      this.container.style.minHeight = `${minHeightTotalPx}px`;
    } else {
      this.container.style.minHeight = '';
    }

    inst.setOption(
      {
        grid: {
          top: gridTopPx,
          bottom: GRID_BOTTOM_PX
        }
      },
      { notMerge: false, lazyUpdate: false }
    );
    inst.resize();

    this.lastSyncedGridTop = gridTopPx;
    this.lastSyncedMinHeightTotalPx = minHeightTotalPx;
  }

  /**
   * Align series data points to the timeline.
   * Port of alignSeriesOnTimeline from chart-renderer.ts (T004).
   */
  /**
   * Map LTS points onto shared timeline slots. `alignStartMs` is window start for this series
   * (same instant as `timeline[0]` for the primary window, or offset for other windows).
   */
  private alignSeriesOnTimeline(
    points: TimeSeriesPoint[],
    timeline: number[],
    alignStartMs: number
  ): (number | null)[] {
    const result: (number | null)[] = new Array(timeline.length).fill(null);

    if (timeline.length === 0) {
      return result;
    }

    const slotWindows = this.computeSlotWindows(timeline, alignStartMs);

    for (let i = 0; i < timeline.length; i++) {
      // `??` fallback is a dead path (computeSlotWindows returns exactly
      // timeline.length windows) — compiler guard for
      // `noUncheckedIndexedAccess` (911/TD-6).
      const slotWindow = slotWindows[i] ?? { expectedTs: 0, slotEndAbs: 0 };

      let matchedValue: number | null = null;
      for (const point of points) {
        if (
          point.timestamp >= slotWindow.expectedTs &&
          point.timestamp < slotWindow.slotEndAbs
        ) {
          matchedValue = point.value;
          break;
        }
      }

      result[i] = matchedValue;
    }

    return result;
  }

  /**
   * Per-slot containment windows `[expectedTs, slotEndAbs)` in a series'
   * alignment space (`expectedTs = alignStartMs + (slotStart - timelineStart)`;
   * the last slot extends by `slotDuration`). ONE implementation of the
   * half-open slot-containment rule (issue #56 bucket mapping), shared by
   * {@link alignSeriesOnTimeline} and the fill-backed derivation (refine:
   * filled-bucket-null-styling §3 item 1).
   */
  private computeSlotWindows(
    timeline: number[],
    alignStartMs: number
  ): Array<{ expectedTs: number; slotEndAbs: number }> {
    const windows: Array<{ expectedTs: number; slotEndAbs: number }> = [];

    if (timeline.length === 0) {
      return windows;
    }

    // `?? 0` fallbacks are dead paths (the `length === 0` early return above
    // makes every index access in range) — compiler guards for
    // `noUncheckedIndexedAccess` (911/TD-6).
    const slotDuration =
      timeline.length > 1
        ? (timeline[timeline.length - 1] ?? 0) -
          (timeline[timeline.length - 2] ?? 0)
        : 86400000;
    const timelineStart = timeline[0] ?? 0;

    for (let i = 0; i < timeline.length; i++) {
      const slotStart = timeline[i] ?? 0;
      const expectedTs = alignStartMs + (slotStart - timelineStart);

      let slotEndAbs: number;
      if (i + 1 < timeline.length) {
        slotEndAbs =
          alignStartMs +
          ((timeline[i + 1] ?? slotStart + slotDuration) - timelineStart);
      } else {
        slotEndAbs = expectedTs + slotDuration;
      }

      windows.push({ expectedTs, slotEndAbs });
    }

    return windows;
  }

  /**
   * Fill-backed derivation (refine: filled-bucket-null-styling §3 item 1):
   * per-slot flags over the shared timeline — a slot is fill-backed iff NO
   * real (non-`filled`) point maps into its bucket, under the SAME half-open
   * containment rule as the alignment (shared {@link computeSlotWindows}).
   * Callers pass the PRE-mutation points array: the post-alignment
   * `carryForwardCurrentCumulativeAtNow` mutation fills aligned slots in place
   * and cannot hide the renderer fill source. One rule covers BOTH fill
   * sources — data-layer carry-forward points (`filled: true`, gap-fill.ts)
   * and the renderer's now-slot carry (which fills slots no real point maps
   * into).
   *
   * Clarification: the flag intentionally also marks slots that were never
   * filled (leading gaps before the first real point; slots past the fill
   * range with no points) — those slots are already `null` in the aligned
   * values, so the split no-ops there; the flag exists to identify slots
   * whose aligned value is NON-null yet fill-backed.
   */
  private computeFillBackedSlots(
    points: TimeSeriesPoint[],
    timeline: number[],
    alignStartMs: number
  ): boolean[] {
    const slotWindows = this.computeSlotWindows(timeline, alignStartMs);

    return slotWindows.map(({ expectedTs, slotEndAbs }) => {
      for (const point of points) {
        if (
          point.filled !== true &&
          point.timestamp >= expectedTs &&
          point.timestamp < slotEndAbs
        ) {
          return false;
        }
      }
      return true;
    });
  }

  /**
   * Zero-backed derivation (refine: zero-increment-as-gap §2 item 2):
   * per-slot flags over the shared timeline — a slot is zero-backed iff it
   * contains ≥ 1 non-filled point AND EVERY non-filled point in the slot
   * window carries `zeroIncrement: true` (ALL predicate, not existential: a
   * mixed window like `change: 5, 0, 5` consumed energy and must NOT be
   * styled as a zero bucket). Same half-open containment rule and
   * PRE-mutation points array as {@link computeFillBackedSlots} (shared
   * {@link computeSlotWindows}); zero-backed slots are disjoint from
   * fill-backed slots by construction (fill = NO non-filled point in window).
   */
  private computeZeroBackedSlots(
    points: TimeSeriesPoint[],
    timeline: number[],
    alignStartMs: number
  ): boolean[] {
    const slotWindows = this.computeSlotWindows(timeline, alignStartMs);

    return slotWindows.map(({ expectedTs, slotEndAbs }) => {
      let realCount = 0;
      let zeroCount = 0;
      for (const point of points) {
        if (
          point.filled !== true &&
          point.timestamp >= expectedTs &&
          point.timestamp < slotEndAbs
        ) {
          realCount++;
          if (point.zeroIncrement === true) {
            zeroCount++;
          }
        }
      }
      return realCount > 0 && zeroCount === realCount;
    });
  }

  /** `ha-card` (or card root) used for Home Assistant theme CSS variables. */
  private getThemeHost(): HTMLElement {
    return (
      (this.container.closest('.ebc-card') as HTMLElement | null) ??
      (this.container.closest('ha-card') as HTMLElement | null) ??
      this.container
    );
  }

  /**
   * Resolve primary color from config, Figma token `--eh-series-current`, or HA aliases (`ha-accent`, …).
   */
  private resolveColor(primaryColorConfig: string): string {
    return resolveSeriesCurrentColor(this.getThemeHost(), primaryColorConfig);
  }

  /**
   * Resolve chart colors from injected `chartTheme` or the card host (`getComputedStyle`).
   */
  private resolveChartTheme(rendererConfig: ChartRendererConfig): ChartThemeResolved {
    if (rendererConfig.chartTheme) {
      return rendererConfig.chartTheme;
    }

    const styles = getComputedStyle(this.getThemeHost());
    const seriesCurrent = this.resolveColor(rendererConfig.primaryColor);
    // Same invariant as renderer-config: the reference color feeds
    // addColorStop via the fill gradient, so an unparseable theme value
    // takes the fallback instead of crashing the paint.
    const seriesReferenceRaw = styles.getPropertyValue('--secondary-text-color').trim();
    const seriesReference = isPaintableColor(seriesReferenceRaw)
      ? seriesReferenceRaw
      : 'rgba(127, 127, 127, 0.4)';
    const grid =
      styles.getPropertyValue('--divider-color').trim() || 'rgba(127, 127, 127, 0.3)';
    const primaryText =
      styles.getPropertyValue('--primary-text-color').trim() || 'rgba(0, 0, 0, 0.87)';
    const secondaryText =
      styles.getPropertyValue('--secondary-text-color').trim() || primaryText;

    const tooltipBackground =
      styles.getPropertyValue('--ha-card-background').trim() ||
      styles.getPropertyValue('--card-background-color').trim() ||
      '#ffffff';

    const tooltipBorder = grid;

    const trendHigher =
      styles.getPropertyValue('--error-color').trim() || '#f44336';
    const trendLower =
      styles.getPropertyValue('--success-color').trim() || '#4caf50';
    const trendSimilar =
      styles.getPropertyValue('--secondary-text-color').trim() || 'rgba(127, 127, 127, 0.55)';
    const trendUnknown =
      styles.getPropertyValue('--disabled-text-color').trim() || trendSimilar;
    const trendMuted =
      styles.getPropertyValue('--disabled-text-color').trim() || trendSimilar;

    const todayFullHeightLine = grid || 'rgba(127, 127, 127, 0.35)';
    const referenceDotBorder = tooltipBackground || '#ffffff';
    // FR-018 tone scale: the shifted current takes the theme's strongest text
    // tone (dominant preview line; bright in dark, dark in light), the shifted
    // reference keeps the disabled-text tone (its fixed lineStyle.opacity
    // de-emphasis is applied in buildOption).
    const previewCurrent = primaryText;
    const previewReference =
      styles.getPropertyValue('--disabled-text-color').trim() || 'rgba(127, 127, 127, 0.55)';

    return {
      seriesCurrent,
      seriesReference,
      referenceDotBorder,
      grid,
      primaryText,
      secondaryText,
      tooltipBackground,
      tooltipBorder,
      todayFullHeightLine,
      trendHigher,
      trendLower,
      trendSimilar,
      trendUnknown,
      trendMuted,
      previewCurrent,
      previewReference
    };
  }

  /**
   * Compute nice max value for Y-axis (T006).
   * Rounds up dataMax to nearest "nice" step value (1, 2, 2.5, 5, 10).
   */
  private niceMax(dataMax: number, splitCount: number): number {
    if (dataMax <= 0) return splitCount;

    const step = Math.pow(10, Math.floor(Math.log10(dataMax / splitCount)));
    const niceSteps = [1, 2, 2.5, 5, 10];
    const normalized = dataMax / step / splitCount;

    let selectedStep: number | undefined;
    for (const candidate of niceSteps) {
      if (normalized <= candidate) {
        selectedStep = candidate;
        break;
      }
    }
    // `10` was already the historical fallback for "no step matched" (911/TD-6).
    const niceStep = (selectedStep ?? 10) * step;
    return Math.ceil(dataMax / niceStep) * niceStep;
  }

  /**
   * Build values for a "null-gap dashed" series.
   * For every contiguous run of `null` values with a non-null value on both sides,
   * it linearly interpolates values across the whole span between the surrounding points
   * (including those non-null endpoints). Outside such spans it returns `null`.
   */
  private buildDashedNullGapValues(
    values: (number | null)[]
  ): (number | null)[] {
    const result: (number | null)[] = new Array(values.length).fill(null);

    let lastNonNullIndex: number | undefined;

    let i = 0;
    while (i < values.length) {
      if (values[i] !== null) {
        lastNonNullIndex = i;
        i++;
        continue;
      }

      // i is at the start of a contiguous null block.
      while (i < values.length && values[i] === null) i++;

      const rightIndex = i < values.length ? i : undefined;
      if (lastNonNullIndex === undefined || rightIndex === undefined) {
        continue;
      }

      const leftIndex = lastNonNullIndex;
      const leftVal = values[leftIndex];
      const rightVal = values[rightIndex];
      if (leftVal == null || rightVal == null) {
        continue; // unreachable: both indices are in range and non-null by construction (911/TD-6)
      }
      const span = rightIndex - leftIndex;

      for (let k = leftIndex; k <= rightIndex; k++) {
        const t = (k - leftIndex) / span;
        result[k] = leftVal + (rightVal - leftVal) * t;
      }

      lastNonNullIndex = rightIndex;
      i = rightIndex + 1; // skip the right endpoint (already included)
    }

    return result;
  }

  /**
   * Fill-carrier series (refine: filled-bucket-null-styling §3 item 2) — B of
   * the two-series split. Same name as the solid series A (legend toggle and
   * tooltip grouping follow A by name), holds `[i, carried]` at the fill-backed
   * slots ONLY, and is pushed right after A only when it carries ≥1 slot.
   *
   * Styling matrix (owner-confirmed): connect_nulls ON → dashed line; OFF →
   * invisible line (opacity 0, NO `lineStyle.type` key — the dashed-series
   * lookup must find nothing under OFF; the SERIES-level `type: 'line'` is
   * kept in BOTH modes — required for the tooltip contribution below).
   * `areaStyle.opacity: 0` in BOTH modes. NOT silent
   * and NO `tooltip: { show: false }` — the carrier must contribute the
   * tooltip row (the formatters skip A's null item → exactly one row per fill
   * slot). `connectNulls: false` in BOTH modes — disjoint fill runs never
   * bridge across real data.
   *
   * Bridge (§2 Target State #2): under ON, an isolated single-slot run draws
   * nothing on its own (a lone point under `showSymbol: false` emits a
   * moveTo-only path — probe-verified), so each maximal contiguous run of
   * length 1 gets ONE dashed markLine segment from the last preceding
   * non-null slot of `currentValues` (the same read the #87 anchor uses;
   * where a real-null gap separates the run from the anchor, the overlay
   * already bridges it — pixel-identical redundancy, uniform rule preferred).
   * markLine items do not enter axis tooltip params → the formatters stay
   * untouched. Multi-slot runs draw their own segment (ends float —
   * accepted); no preceding non-null slot → no bridge (gap); OFF → no bridge
   * (gap per the matrix).
   */
  private buildFillCarrierSeries(
    name: string,
    currentValues: (number | null)[],
    fillBacked: boolean[],
    connectNulls: boolean,
    lineColor: string
  ): LineSeriesOption | null {
    const carrierValues = currentValues.map((y, i) =>
      fillBacked[i] === true && y !== null ? [i, y] : null
    );
    if (!carrierValues.some((v) => v !== null)) {
      return null;
    }

    const carrier: LineSeriesOption = {
      name,
      type: 'line',
      color: lineColor,
      data: carrierValues,
      lineStyle: connectNulls
        ? { type: 'dashed', color: lineColor, width: 1.5 }
        : { color: lineColor, opacity: 0 },
      areaStyle: { opacity: 0 },
      connectNulls: false,
      showSymbol: false,
      smooth: false,
      itemStyle: { color: lineColor },
      emphasis: { focus: 'none' }
    };

    if (connectNulls) {
      // A slot belongs to B iff it is fill-backed with a non-null aligned value.
      const carriedAt = (idx: number): number | null => {
        const y = currentValues[idx];
        return fillBacked[idx] === true && typeof y === 'number' ? y : null;
      };
      const segments: MarkLineData = [];
      for (let i = 0; i < currentValues.length; i++) {
        const y = carriedAt(i);
        if (y === null) continue;
        // Multi-slot run: the carrier draws its own segment (ends float).
        if (carriedAt(i - 1) !== null || carriedAt(i + 1) !== null) continue;
        // Anchor: last preceding slot with a non-null currentValues read.
        let anchor: { idx: number; y: number } | null = null;
        for (let j = i - 1; j >= 0; j--) {
          const v = currentValues[j];
          if (typeof v === 'number') {
            anchor = { idx: j, y: v };
            break;
          }
        }
        if (anchor === null) continue; // no preceding non-null slot → gap
        segments.push([
          {
            coord: [anchor.idx, anchor.y],
            lineStyle: { type: 'dashed', color: lineColor, width: 1.5 }
          },
          {
            coord: [i, y],
            lineStyle: { type: 'dashed', color: lineColor, width: 1.5 }
          }
        ]);
      }
      if (segments.length > 0) {
        carrier.markLine = {
          silent: true,
          symbol: ['none', 'none'],
          label: { show: false },
          data: segments
        };
      }
    }

    return carrier;
  }

  /**
   * Build EChart option configuration (T008–T012).
   * Handles chart layout, axes, legend, tooltip, and series data.
   * `fillBacked` pairs with `currentValues`: the per-slot fill-provenance
   * flags computed in `update()` from the PRE-mutation points (refine:
   * filled-bucket-null-styling §3 item 2). `zeroBacked`/`zeroBackedRef` are
   * the zero-increment provenance masks (refine: zero-increment-as-gap §2
   * item 2), consumed only when `rendererConfig.zeroIncrementAsGap === true`.
   */
  private buildOption(
    currentValues: (number | null)[],
    referenceValues: (number | null)[],
    contextSeries: Array<{ name: string; values: (number | null)[] }>,
    fullTimeline: number[],
    rendererConfig: ChartRendererConfig,
    labels: { current: string; reference: string },
    theme: ChartThemeResolved,
    fillBacked: boolean[],
    zeroBacked: boolean[],
    zeroBackedRef: boolean[]
  ): EChartsOption {
    // Zero-increment gap styling gate (refine: zero-increment-as-gap): the
    // YAML mapping defaults the key to true; only an explicit `false` opts out.
    const zeroGapOn = rendererConfig.zeroIncrementAsGap === true;
    // Compute nice max Y value (no hardcoded minimum — niceMax handles dataMax <= 0)
    const allNonNull = [
      ...(currentValues.filter((v) => v !== null) as number[]),
      ...(referenceValues.filter((v) => v !== null) as number[]),
      ...contextSeries.flatMap((c) => c.values.filter((v) => v !== null) as number[])
    ];
    const dataMax = allNonNull.length > 0 ? Math.max(...allNonNull) : 0;
    const yMax = this.niceMax(dataMax, 4);
    const yAxisNumberLocale = rendererConfig.numberLocale;
    const yAxisPrecision = rendererConfig.precision;
    const yAxisUnit = rendererConfig.unit;
    const yAxisNumberFormatter = new Intl.NumberFormat(yAxisNumberLocale, {
      maximumFractionDigits: yAxisPrecision,
      minimumFractionDigits: 0
    });
    // ECharts tick values for `G`/`M` can drift slightly from `yMax` due to float precision.
    // UX expectation: the "max tick" should get the unit label reliably.
    const yMaxEps = Math.max(1e-12, Math.abs(yMax) * 1e-9);

    // Y-axis label budget (bug: y-axis-label-clipping): measure the widest rendered
    // tick line (0 / mid / max) and size grid.left to it so the label sits flush
    // against the left canvas edge and the plot area fills the full card width.
    let widestYLabelPx = 0;
    for (const tickValue of [0, yMax / 2, yMax]) {
      const parts = formatYAxisTickLabel(
        tickValue,
        yMax,
        yMaxEps,
        yAxisNumberFormatter,
        yAxisUnit
      );
      for (const line of parts.lines) {
        widestYLabelPx = Math.max(widestYLabelPx, measureYAxisLabelWidth(line));
      }
    }
    const gridLeftPx = Math.ceil(widestYLabelPx) + AXIS_TICK_LABEL_GAP_PX;

    const xMax = Math.max(fullTimeline.length - 1, 0);
    const xIntervalLegacy = xMax > 0 ? Math.max(1, Math.round(xMax / 4)) : 1;
    const currentSeriesVisible = currentValues.some((v) => v !== null);
    // T030: in preview the X-axis always uses the data-present style (edge labels only),
    // so a shifted period with no data is labeled identically to one with data (FR-021).
    const xAxisUsesDataStyle =
      currentSeriesVisible || rendererConfig.previewMode === true;
    const mode = rendererConfig.xAxisMode ?? "adaptive";

    // “Today” pointer = bucket within **current window** on the shared axis (006 FR-B), not the longest window’s calendar.
    const w0s = rendererConfig.currentWindowStartMs;
    const w0e = rendererConfig.currentWindowEndMs;
    const tz = rendererConfig.haTimeZone ?? 'UTC';
    const agg = rendererConfig.primaryAggregation ?? 'day';
    // T028: in preview the window is shifted into the past, so "now" falls outside it and
    // findNowSlotIndexOnComparisonAxis clamps to the last bucket — a bold "today" tick on a
    // wrong (past) date. The today marker is not drawn in preview (FR-018/FR-021); force -1.
    const todaySlotIndex =
      rendererConfig.previewMode === true
        ? -1
        : w0s != null && w0e != null
          ? findNowSlotIndexOnComparisonAxis(
              fullTimeline,
              w0s,
              w0e,
              agg,
              tz,
              Date.now()
            )
          : findTimelineSlotContainingInstant(fullTimeline, Date.now());

    const comparisonAxisHints: ComparisonAxisLabelHints | undefined =
      rendererConfig.singleWindowMode !== true
        ? {
            omitYearOnAxis: rendererConfig.comparisonAxisOmitYear === true,
            dayOfMonthOnlyOnAxis:
              rendererConfig.comparisonAxisDayOfMonthOnly === true
          }
        : undefined;

    const xLabelStops = (() => {
      if (mode === "forced") {
        return new Set<number>([
          0,
          xIntervalLegacy,
          xIntervalLegacy * 2,
          xIntervalLegacy * 3,
          xMax
        ]);
      }
      if (xAxisUsesDataStyle) {
        const stops = new Set<number>([0, xMax]);
        if (todaySlotIndex >= 0) {
          stops.add(todaySlotIndex);
        }
        return stops;
      }
      return new Set<number>([
        0,
        xIntervalLegacy,
        xIntervalLegacy * 2,
        xIntervalLegacy * 3,
        xMax
      ]);
    })();

    const xAxisTickInterval =
      mode === "forced"
        ? xIntervalLegacy
        : xAxisUsesDataStyle
          ? 1
          : xIntervalLegacy;

    const formatXAxisLabel = (value: number): string => {
      const tick = Math.round(value);
      if (tick < 0 || tick > xMax) return '';
      if (!xLabelStops.has(tick)) return '';
      if (tick >= fullTimeline.length) return '';

      const modeInner = rendererConfig.xAxisMode ?? "adaptive";
      const zone = rendererConfig.haTimeZone ?? "UTC";
      const labelLocale =
        rendererConfig.xAxisLabelLocale ?? rendererConfig.language ?? "en";

      if (modeInner === "forced" && rendererConfig.xAxisFormatPattern) {
        const ms = fullTimeline[tick];
        if (ms === undefined) return ''; // dead path: tick is range-checked above (911/TD-6)
        return formatForcedTickLabel(
          ms,
          zone,
          labelLocale,
          rendererConfig.xAxisFormatPattern
        );
      }

      const agg = rendererConfig.primaryAggregation ?? "day";
      const tailFrom = rendererConfig.tailLabelFromIndex;
      const hasTailContext =
        tailFrom != null &&
        tailFrom < fullTimeline.length &&
        fullTimeline.length > 0;
      const tickOpts =
        hasTailContext ||
        comparisonAxisHints != null ||
        rendererConfig.hour12 !== undefined
          ? {
              ...(hasTailContext && tailFrom != null
                ? { tailFromIndex: tailFrom }
                : {}),
              ...(comparisonAxisHints != null
                ? { comparisonHints: comparisonAxisHints }
                : {}),
              ...(rendererConfig.hour12 !== undefined
                ? { hour12: rendererConfig.hour12 }
                : {})
            }
          : undefined;
      return formatAdaptiveTickLabel(
        tick,
        fullTimeline,
        zone,
        labelLocale,
        agg,
        tickOpts
      );
    };

    /** Figma: edge ticks 11px secondary; “today” tick 14px bold primary (when in range). */
    const xAxisRichAdaptive = mode === 'adaptive' && xAxisUsesDataStyle;


    const xAxisAxisLabel = xAxisRichAdaptive
      ? {
          formatter: (value: number) => {
            const text = formatXAxisLabel(value);
            if (!text) return '';
            const tick = Math.round(value);
            if (todaySlotIndex >= 0 && tick === todaySlotIndex) {
              return `{edge|\u00A0}\n{today|${escapeEchartsRichAxisPiece(text)}}`;
            }
            return `{edge|${escapeEchartsRichAxisPiece(text)}}`;
          },
          margin: AXIS_TICK_LABEL_GAP_PX,
          rotate: 0,
          hideOverlap: false,
          alignMinLabel: 'left' as const,
          alignMaxLabel: 'right' as const,
          rich: {
            edge: {
              color: theme.secondaryText,
              ...X_AXIS_RICH_EDGE_METRICS
            },
            today: {
              color: theme.primaryText,
              ...X_AXIS_RICH_TODAY_METRICS
            }
          }
        }
      : {
          color: theme.primaryText,
          formatter: (value: number) => formatXAxisLabel(value),
          margin: AXIS_TICK_LABEL_GAP_PX,
          rotate: 0,
          hideOverlap: true,
          alignMinLabel: 'left' as const,
          alignMaxLabel: 'right' as const
        };

    const fillCurrentOpacity = Math.min(
      Math.max(rendererConfig.fillCurrentOpacity, 0),
      100
    ) / 100;
    const fillReferenceOpacity = Math.min(
      Math.max(rendererConfig.fillReferenceOpacity, 0),
      100
    ) / 100;

    const showReferenceLine =
      rendererConfig.showReferenceComparison !== false &&
      referenceValues.some((v) => v !== null);

    const series: LineSeriesOption[] = [];

    // Transient time-window preview (909 US3, T013): draw ONLY the shifted current
    // (primary text tone — the dominant preview line) and, when present, the
    // shifted reference (disabled text tone at reduced line opacity — de-emphasized
    // but clearly readable above the grid lines). The live current/reference
    // series, forecast, and today marker are not drawn, and the shifted current
    // must NOT reuse the current series' color (FR-018/FR-019).
    if (rendererConfig.previewMode === true) {
      series.push({
        name: labels.current,
        type: 'line',
        color: theme.previewCurrent,
        // Fill-backed split (refine: filled-bucket-null-styling): the preview
        // branch applies the same split + bridge as the live branch — A nulls
        // the fill-backed slots, the same-name carrier B follows in preview
        // tone (FR-018/FR-019: the shifted current never reuses the live
        // series' color). Zero-backed slots (refine: zero-increment-as-gap)
        // join the same split under the `zeroIncrementAsGap` gate.
        data: currentValues.map((y, i) =>
          zeroGapOn && zeroBacked[i] === true
            ? null
            : fillBacked[i] === true
              ? null
              : y !== null
                ? [i, y]
                : null
        ),
        lineStyle: { color: theme.previewCurrent, width: 1.5 },
        areaStyle: { color: theme.previewCurrent, opacity: 0 },
        connectNulls: false,
        showSymbol: false,
        smooth: false,
        symbol: 'circle',
        symbolSize: 6,
        emphasis: {
          focus: 'series',
          itemStyle: { color: theme.previewCurrent },
          lineStyle: { color: theme.previewCurrent }
        },
        itemStyle: { color: theme.previewCurrent }
      });

      const previewFillCarrier = this.buildFillCarrierSeries(
        labels.current,
        currentValues,
        fillBacked,
        rendererConfig.connectNulls,
        theme.previewCurrent
      );
      if (previewFillCarrier) {
        series.push(previewFillCarrier);
      }

      // Zero-increment carrier (refine: zero-increment-as-gap T-010): current
      // only in preview (mirrors the fill-split precedent); the `connectNulls`
      // parameter is hardwired `true` = always-dashed mode, ignoring
      // rendererConfig.connectNulls.
      if (zeroGapOn) {
        const previewZeroCarrier = this.buildFillCarrierSeries(
          labels.current,
          currentValues,
          zeroBacked,
          true,
          theme.previewCurrent
        );
        if (previewZeroCarrier) {
          series.push(previewZeroCarrier);
        }
      }

      const previewHasReference = referenceValues.some((v) => v !== null);
      if (previewHasReference) {
        series.push({
          name: labels.reference,
          type: 'line',
          color: theme.previewReference,
          data: referenceValues.map((y, i) => (y !== null ? [i, y] : null)),
          lineStyle: {
            color: theme.previewReference,
            width: 1.5,
            opacity: PREVIEW_REFERENCE_LINE_OPACITY
          },
          areaStyle: { color: theme.previewReference, opacity: 0 },
          connectNulls: false,
          showSymbol: false,
          smooth: false,
          symbol: 'circle',
          symbolSize: 6,
          emphasis: {
            focus: 'series',
            itemStyle: { color: theme.previewReference },
            lineStyle: { color: theme.previewReference }
          },
          itemStyle: { color: theme.previewReference }
        });
      }

      const previewLegendData: string[] = [labels.current];
      if (previewHasReference) {
        previewLegendData.push(labels.reference);
      }

      return {
        animation: false,
        grid: {
          containLabel: false,
          left: gridLeftPx,
          right: AXIS_TICK_LABEL_GAP_PX,
          top: GRID_TOP_FALLBACK_PX,
          bottom: GRID_BOTTOM_PX
        },
        legend: {
          show: rendererConfig.showLegend === true,
          ...(rendererConfig.showLegend === true ? { data: previewLegendData } : {}),
          top: 0,
          left: 'center',
          textStyle: { color: theme.primaryText },
          pageTextStyle: { color: theme.primaryText }
        },
        tooltip: {
          trigger: 'axis',
          backgroundColor: theme.tooltipBackground,
          borderColor: theme.tooltipBorder,
          borderWidth: 1,
          textStyle: { color: theme.primaryText },
          axisPointer: {
            type: 'shadow',
            shadowStyle: { color: theme.grid, opacity: 0.2 }
          },
          appendTo: this.container,
          formatter: (params: unknown) => {
            const items = Array.isArray(params) ? params : [params];
            const slotIndex = resolveTimelineSlotIndexFromAxisParams(
              items,
              fullTimeline.length,
              { currentName: labels.current, referenceName: labels.reference }
            );
            const numberFormatter = new Intl.NumberFormat(rendererConfig.numberLocale, {
              minimumFractionDigits: rendererConfig.precision,
              maximumFractionDigits: rendererConfig.precision
            });
            const escapeHtml = (value: string): string =>
              value
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
            const header = formatTooltipHeader({
              slotIndex,
              fullTimeline,
              zone: rendererConfig.haTimeZone ?? 'UTC',
              labelLocale: rendererConfig.xAxisLabelLocale ?? rendererConfig.language ?? 'en',
              primaryAggregation: rendererConfig.primaryAggregation ?? 'day',
              mergedDurationMs: rendererConfig.mergedDurationMs ?? 0,
              tooltipFormatPattern: rendererConfig.tooltipFormatPattern,
              comparisonHints: comparisonAxisHints,
              hour12: rendererConfig.hour12
            });
            const valueLines: string[] = [];
            for (const p of items) {
              const item: TooltipAxisItem = p ?? {};
              const seriesName = typeof item?.seriesName === 'string' ? item.seriesName : '';
              if (seriesName !== labels.current && seriesName !== labels.reference) {
                continue;
              }
              const candidate = item?.data ?? item?.value;
              const y = Array.isArray(candidate)
                ? candidate.length > 1
                  ? candidate[1]
                  : candidate[0]
                : candidate;
              if (y === null || y === undefined) continue;
              const yNum = typeof y === 'number' ? y : Number(y);
              if (!Number.isFinite(yNum)) continue;
              const escapedSeries = escapeHtml(seriesName);
              const escapedUnit = escapeHtml(rendererConfig.unit);
              valueLines.push(
                `<div class="tooltip-row">${escapedSeries ? `${escapedSeries}: ` : ''}${numberFormatter.format(yNum)} ${escapedUnit}</div>`
              );
            }
            return `<div class="tooltip-container"><div class="tooltip-header">${escapeHtml(
              header
            )}</div>${valueLines.join('')}</div>`;
          }
        },
        xAxis: {
          type: 'value',
          min: 0,
          max: xMax,
          interval: xAxisTickInterval,
          boundaryGap: [0, 0],
          splitLine: { show: false },
          axisTick: { show: false },
          axisLine: { show: false },
          axisLabel: xAxisAxisLabel
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: yMax,
          splitNumber: 4,
          splitLine: {
            show: true,
            lineStyle: { color: theme.grid, width: 1 }
          },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            color: theme.primaryText,
            formatter: (value: number) =>
              formatYAxisTickLabel(
                value,
                yMax,
                yMaxEps,
                yAxisNumberFormatter,
                yAxisUnit
              ).label,
            margin: AXIS_TICK_LABEL_GAP_PX,
            align: 'right',
            rich: {
              yNum: { align: 'right' as const },
              yUnit: { align: 'right' as const }
            }
          }
        },
        series
      };
    }

    // Paint order (ECharts: later series draw on top): oldest windows first, current last before forecast.
    // context[] is ordered by rising window index (2,3,…); higher index = further back = older — reverse for bottom→top.
    for (const ctx of [...contextSeries].reverse()) {
      series.push({
        name: ctx.name,
        type: 'line',
        color: theme.seriesReference,
        data: ctx.values.map((y, i) => (y !== null ? [i, y] : null)),
        lineStyle: { color: theme.seriesReference, width: 1, opacity: 0.42 },
        areaStyle: { opacity: 0 },
        connectNulls: false,
        showSymbol: false,
        smooth: false,
        silent: true,
        tooltip: { show: false },
        emphasis: { focus: 'none' }
      });
    }

    // Captured object instead of an index-before-push lookup: `markLine`/
    // `markPoint` are attached below and the flag forbids index access (911/TD-6).
    let solidReferenceSeries: LineSeriesOption | undefined;
    if (showReferenceLine) {
      solidReferenceSeries = {
        name: labels.reference,
        type: 'line',
        color: theme.seriesReference,
        data: referenceValues.map((y, i) =>
          zeroGapOn && zeroBackedRef[i] === true ? null : y !== null ? [i, y] : null
        ),
        lineStyle: { color: theme.seriesReference, width: 1.5 },
        areaStyle: {
          color:
            rendererConfig.fillReference && rendererConfig.fillReferenceGradient
              ? verticalFillGradient(theme.seriesReference, fillReferenceOpacity)
              : theme.seriesReference,
          opacity: rendererConfig.fillReference
            ? rendererConfig.fillReferenceGradient
              ? 1
              : fillReferenceOpacity
            : 0
        },
        connectNulls: false,
        showSymbol: false,
        smooth: false,
        symbol: 'circle',
        symbolSize: 6,
        emphasis: {
          focus: 'series',
          itemStyle: { color: theme.seriesReference },
          lineStyle: { color: theme.seriesReference }
        },
        itemStyle: { color: theme.seriesReference }
      };
      series.push(solidReferenceSeries);

      // Zero-increment carrier (refine: zero-increment-as-gap T-009): sits
      // immediately after the reference solid (same-name grouping); the
      // `connectNulls` parameter is hardwired `true` = always-dashed mode,
      // ignoring rendererConfig.connectNulls.
      if (zeroGapOn) {
        const zeroReferenceCarrier = this.buildFillCarrierSeries(
          labels.reference,
          referenceValues,
          zeroBackedRef,
          true,
          theme.seriesReference
        );
        if (zeroReferenceCarrier) {
          series.push(zeroReferenceCarrier);
        }
      }

      const dashedReferenceValues = this.buildDashedNullGapValues(referenceValues);
      if (rendererConfig.connectNulls && dashedReferenceValues.some((v) => v !== null)) {
        series.push({
          name: `${labels.reference} (dashed)`,
          type: 'line',
          color: theme.seriesReference,
          data: dashedReferenceValues.map((y, i) => (y !== null ? [i, y] : null)),
          lineStyle: { type: 'dashed', color: theme.seriesReference, width: 1.5 },
          areaStyle: {
            opacity: 0
          },
          connectNulls: false,
          showSymbol: false,
          smooth: false,
          itemStyle: { color: theme.seriesReference },
          silent: true,
          tooltip: { show: false },
          emphasis: { focus: 'none' }
        });
      }
    }

    const primaryColor = theme.seriesCurrent;
    const solidCurrentSeries: LineSeriesOption = {
      name: labels.current,
      type: 'line',
      color: primaryColor,
      // Fill-backed split (refine: filled-bucket-null-styling): A nulls the
      // fill-backed slots — the carried values move to the same-name carrier B
      // (pushed below); `fillBacked[i] === true` keeps the noUncheckedIndexedAccess
      // undefined case on the real-data side. Zero-backed slots
      // (refine: zero-increment-as-gap) join the same split under the gate.
      data: currentValues.map((y, i) =>
        zeroGapOn && zeroBacked[i] === true
          ? null
          : fillBacked[i] === true
            ? null
            : y !== null
              ? [i, y]
              : null
      ),
      lineStyle: { color: primaryColor, width: 1.5 },
      areaStyle: {
        color:
          rendererConfig.fillCurrent && rendererConfig.fillCurrentGradient
            ? verticalFillGradient(primaryColor, fillCurrentOpacity)
            : primaryColor,
        opacity: rendererConfig.fillCurrent
          ? rendererConfig.fillCurrentGradient
            ? 1
            : fillCurrentOpacity
          : 0
      },
      connectNulls: false,
      showSymbol: false,
      smooth: false,
      symbol: 'circle',
      symbolSize: 6,
      emphasis: {
        focus: 'series',
        itemStyle: { color: primaryColor },
        lineStyle: { color: primaryColor }
      },
      itemStyle: { color: primaryColor }
    };
    series.push(solidCurrentSeries);

    // The carrier sits immediately after A (same name → legend/tooltip grouping
    // follows A) and only when it carries at least one fill-backed slot.
    const fillCarrier = this.buildFillCarrierSeries(
      labels.current,
      currentValues,
      fillBacked,
      rendererConfig.connectNulls,
      primaryColor
    );
    if (fillCarrier) {
      series.push(fillCarrier);
    }

    // Zero-increment carrier (refine: zero-increment-as-gap T-009): same-name,
    // sits after the fill carrier; the `connectNulls` parameter is hardwired
    // `true` = always-dashed mode, ignoring rendererConfig.connectNulls.
    if (zeroGapOn) {
      const zeroCarrier = this.buildFillCarrierSeries(
        labels.current,
        currentValues,
        zeroBacked,
        true,
        primaryColor
      );
      if (zeroCarrier) {
        series.push(zeroCarrier);
      }
    }

    if (rendererConfig.connectNulls) {
      const dashedCurrentValues = this.buildDashedNullGapValues(currentValues);
      if (dashedCurrentValues.some((v) => v !== null)) {
        series.push({
          name: `${labels.current} (dashed)`,
          type: 'line',
          color: primaryColor,
          data: dashedCurrentValues.map((y, i) => (y !== null ? [i, y] : null)),
          lineStyle: { type: 'dashed', color: primaryColor, width: 1.5 },
          areaStyle: {
            opacity: 0
          },
          connectNulls: false,
          showSymbol: false,
          smooth: false,
          itemStyle: { color: primaryColor },
          silent: true,
          tooltip: { show: false },
          emphasis: { focus: 'none' }
        });
      }
    }

    // Today: full-height guide line + optional delta segment between series (Figma §2.1)

    if (todaySlotIndex >= 0) {
      const todayCurrentY = currentValues[todaySlotIndex] ?? null;
      const todayReferenceY = referenceValues[todaySlotIndex] ?? null;
      // Issue #87 (solution d): the delta segment endpoint is the today-slot
      // reference value — the same containment read the panel anchor uses, so
      // segment, dot and panel agree by construction (the old panel-value sync
      // field is retired). The reference dot (markPoint) stays on the line at
      // `todayReferenceY`.
      const deltaReferenceY = todayReferenceY;

      const deltaColor =
        rendererConfig.chartSemanticOutcome != null
          ? semanticResolvedLineColor(theme, rendererConfig.chartSemanticOutcome)
          : trendResolvedLineColor(theme, rendererConfig.chartTrend);

      const markLineData: MarkLineData = [
        {
          xAxis: todaySlotIndex,
          lineStyle: {
            color: theme.todayFullHeightLine,
            type: 'dashed',
            width: 1
          }
        }
      ];

      if (
        todayCurrentY !== null &&
        deltaReferenceY !== null &&
        Math.abs(todayCurrentY - deltaReferenceY) > yMaxEps
      ) {
        const yLo = Math.min(todayCurrentY, deltaReferenceY);
        const yHi = Math.max(todayCurrentY, deltaReferenceY);
        markLineData.push([
          {
            coord: [todaySlotIndex, yLo],
            lineStyle: { color: deltaColor, width: 3, type: 'solid' }
          },
          {
            coord: [todaySlotIndex, yHi],
            lineStyle: { color: deltaColor, width: 3, type: 'solid' }
          }
        ]);
      }

      const markPointData: MarkPointData = [];
      if (todayCurrentY !== null) {
        markPointData.push({
          // `name` is required by ECharts' MarkPointDataItemOption; the dot is silent
          // (no tooltip/legend identity), so an empty name is the faithful "no name".
          name: '',
          coord: [todaySlotIndex, todayCurrentY],
          symbol: 'circle',
          symbolSize: 8,
          itemStyle: {
            color: primaryColor,
            borderColor: theme.referenceDotBorder,
            borderWidth: 2
          }
        });
      }

      solidCurrentSeries.markLine = {
        silent: true,
        symbol: ['none', 'none'],
        label: { show: false },
        data: markLineData,
        lineStyle: { type: 'dashed', color: theme.todayFullHeightLine, width: 1 }
      };

      solidCurrentSeries.markPoint = {
        silent: true,
        data: markPointData
      };

      if (solidReferenceSeries !== undefined && todayReferenceY !== null) {
        solidReferenceSeries.markPoint = {
          silent: true,
          data: [
            {
              // `name` is required by ECharts' MarkPointDataItemOption; silent dot → no name.
              name: '',
              coord: [todaySlotIndex, todayReferenceY],
              symbol: 'circle',
              symbolSize: 7,
              itemStyle: {
                color: theme.seriesReference,
                borderColor: theme.referenceDotBorder,
                borderWidth: 2
              }
            }
          ]
        };
      }

      // Forecast series (T012)
      if (
        rendererConfig.showForecast &&
        todaySlotIndex >= 0 &&
        todayCurrentY !== null &&
        rendererConfig.forecastTotal !== undefined
      ) {
        series.push({
          name: rendererConfig.forecastLabel,
          type: 'line',
          color: primaryColor,
          data: [[todaySlotIndex, todayCurrentY], [fullTimeline.length - 1, rendererConfig.forecastTotal]],
          lineStyle: { type: 'dashed', color: primaryColor, width: 1.5 },
          areaStyle: { opacity: 0 },
          showSymbol: false,
          connectNulls: false,
          symbol: 'circle',
          symbolSize: 6,
          emphasis: {
            focus: 'series',
            itemStyle: { color: primaryColor },
            lineStyle: { color: primaryColor }
          },
          itemStyle: { color: primaryColor }
        });
      }
    } else {
      // No today marker - add empty mark point arrays
      solidCurrentSeries.markPoint = { silent: true, data: [] };
      solidCurrentSeries.markLine = {
        silent: true,
        symbol: ['none', 'none'],
        label: { show: false },
        data: [],
        lineStyle: { type: 'dashed', color: primaryColor, width: 1.5 }
      };
      if (solidReferenceSeries !== undefined) {
        solidReferenceSeries.markPoint = { silent: true, data: [] };
      }
    }

    const todayCurrentForLegend =
      todaySlotIndex >= 0 ? (currentValues[todaySlotIndex] ?? null) : null;
    const willShowForecast =
      todaySlotIndex >= 0 &&
      rendererConfig.showForecast &&
      todayCurrentForLegend !== null &&
      rendererConfig.forecastTotal !== undefined;

    const legendData: string[] = [labels.current];
    if (showReferenceLine) {
      legendData.push(labels.reference);
    }
    if (willShowForecast) {
      legendData.push(rendererConfig.forecastLabel);
    }

    const option: EChartsOption = {
      animation: false,
      // Explicit grid bounds — `containLabel: false` so each side means the exact pixel distance
      // from the chart canvas edge to the axis line. Labels hang outside the plot area into the
      // reserved space. GRID_BOTTOM_PX is always the full two-line budget so chart height is
      // stable regardless of whether "today" is in range. grid.left is sized to the widest
      // Y-axis label sized to the widest tick line so the label sits flush
      // against the left canvas edge (bug: y-axis-label-clipping).
      grid: {
        containLabel: false,
        left: gridLeftPx,
        right: AXIS_TICK_LABEL_GAP_PX,
        top: GRID_TOP_FALLBACK_PX,
        bottom: GRID_BOTTOM_PX
      },
      legend: {
        show: rendererConfig.showLegend === true,
        ...(rendererConfig.showLegend === true ? { data: legendData } : {}),
        top: 0,
        left: 'center',
        textStyle: { color: theme.primaryText },
        pageTextStyle: { color: theme.primaryText }
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: theme.tooltipBackground,
        borderColor: theme.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: theme.primaryText },
        axisPointer: {
          type: 'shadow',
          // Tint from `--divider-color` (same as split lines); opacity keeps the overlay subtle.
          shadowStyle: { color: theme.grid, opacity: 0.2 }
        },
        appendTo: this.container,
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const slotIndex = resolveTimelineSlotIndexFromAxisParams(
            items,
            fullTimeline.length,
            {
              currentName: labels.current,
              referenceName: labels.reference
            }
          );

          const numberLocale = rendererConfig.numberLocale;
          const precision = rendererConfig.precision;
          const unit = rendererConfig.unit;

          const numberFormatter = new Intl.NumberFormat(numberLocale, {
            minimumFractionDigits: precision,
            maximumFractionDigits: precision
          });

          const escapeHtml = (value: string): string =>
            value
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;');

          const labelLocale =
            rendererConfig.xAxisLabelLocale ?? rendererConfig.language ?? 'en';
          const header = formatTooltipHeader({
            slotIndex,
            fullTimeline,
            zone: rendererConfig.haTimeZone ?? 'UTC',
            labelLocale,
            primaryAggregation: rendererConfig.primaryAggregation ?? 'day',
            mergedDurationMs: rendererConfig.mergedDurationMs ?? 0,
            tooltipFormatPattern: rendererConfig.tooltipFormatPattern,
            comparisonHints: comparisonAxisHints,
            hour12: rendererConfig.hour12
          });

          const valueLines: string[] = [];
          for (const p of items) {
            const item: TooltipAxisItem = p ?? {};

            const seriesName = typeof item?.seriesName === 'string' ? item.seriesName : '';
            if (
              seriesName !== labels.current &&
              seriesName !== labels.reference &&
              seriesName !== rendererConfig.forecastLabel
            ) {
              continue;
            }

            // A+ (bug: tooltip-reference-mismatch): at the open "today" slot the
            // forecast row duplicates the current cumulative — omit it there.
            if (
              seriesName === rendererConfig.forecastLabel &&
              slotIndex === todaySlotIndex
            ) {
              continue;
            }

            // Issue #87 (solution d): the reference row reads the item's own
            // today-slot value — the same containment read the panel anchor and
            // the delta segment use, so all three agree by construction (the
            // old panel-value sync is retired).
            const candidate = item?.data ?? item?.value;
            let y: unknown;
            if (Array.isArray(candidate)) {
              y = candidate.length > 1 ? candidate[1] : candidate[0];
            } else {
              y = candidate;
            }

            if (y === null || y === undefined) continue;

            const yNum = typeof y === 'number' ? y : Number(y);
            if (!Number.isFinite(yNum)) continue;
            const formatted = numberFormatter.format(yNum);
            const escapedSeries = escapeHtml(seriesName);
            const escapedUnit = escapeHtml(unit);

            valueLines.push(
              `<div class="tooltip-row">${escapedSeries ? `${escapedSeries}: ` : ''}${formatted} ${escapedUnit}</div>`
            );
          }

          const valuesHtml = valueLines.join('');
          return `<div class="tooltip-container"><div class="tooltip-header">${escapeHtml(
            header
          )}</div>${valuesHtml}</div>`;
        }
      },
      xAxis: {
        type: 'value',
        min: 0,
        max: xMax,
        interval: xAxisTickInterval,
        // For `value` axis ECharts typings expect a tuple; [0,0] means "no gap".
        boundaryGap: [0, 0],
        splitLine: { show: false },
        // Show only a few readable labels (avoid overlapping text).
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: xAxisAxisLabel
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yMax,
        splitNumber: 4,
        splitLine: {
          show: true,
          lineStyle: { color: theme.grid, width: 1 }
        },
        // Oś ma się składać tylko z ticków i wartości (bez pionowej linii osi).
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: theme.primaryText,
          formatter: (value: number) =>
            formatYAxisTickLabel(
              value,
              yMax,
              yMaxEps,
              yAxisNumberFormatter,
              yAxisUnit
            ).label,
          margin: AXIS_TICK_LABEL_GAP_PX,
          // Ensures the margin translates to spacing on the right side.
          align: 'right',
          // Two-line max-tick label (number + unit): both lines right-aligned.
          rich: {
            yNum: { align: 'right' as const },
            yUnit: { align: 'right' as const }
          }
        }
      },
      series
    };

    return option;
  }

  /**
   * Update chart with new data (T013).
   * Aligns series to timeline, checks hash for perf, builds option, updates instance.
   */
  update(
    comparisonSeries: ComparisonSeries,
    fullTimeline: number[],
    rendererConfig: ChartRendererConfig,
    labels: { current: string; reference: string }
  ): void {
    if (!this.instance) return;

    // Issue #80 fast path: in the ready state the series and timeline identities
    // are stable between loads (only `_loadData()` rebuilds `_state`), while
    // `rendererConfig` is rebuilt fresh on every `hass` tick and the carry-forward
    // fill depends on the "now" slot. When all four inputs are unchanged the full
    // recompute below would produce identical output — skip it before any
    // alignment/stringify work. The value-hash path below stays as the fallback.
    const nowMs = Date.now();
    // Theme resolution is O(1) (a fixed set of CSS-variable reads) and reads
    // *live* HA tokens, which can change without the config object changing —
    // snapshot it into the fingerprint so a theme switch still re-renders.
    const theme = this.resolveChartTheme(rendererConfig);
    // The fingerprint strips `fullTimeline` (up to 5 000 timestamps embedded in
    // the config) and `previewSeries` (the whole series object): both are
    // identity-checked via the arguments instead. Invariant: both call sites
    // pass the same array/object to `update()` and inside the config
    // (`cumulative-comparison-chart.ts` ready + preview paths).
    const cfgKey = JSON.stringify({
      ...rendererConfig,
      fullTimeline: undefined,
      previewSeries: undefined,
      theme
    });
    const nowKey = carryForwardNowSlotKey(
      comparisonSeries.aggregation ?? "day",
      rendererConfig.currentWindowStartMs,
      nowMs,
      rendererConfig.haTimeZone ?? "UTC"
    );
    if (
      this.lastFastSeries === comparisonSeries &&
      this.lastFastTimeline === fullTimeline &&
      this.lastFastCfgKey === cfgKey &&
      this.lastFastNowKey === nowKey
    ) {
      return;
    }
    this.lastFastSeries = comparisonSeries;
    this.lastFastTimeline = fullTimeline;
    this.lastFastCfgKey = cfgKey;
    this.lastFastNowKey = nowKey;

    const t0 = fullTimeline[0] ?? 0;
    const aligns = rendererConfig.windowAlignStartsMs ?? [];
    const align0 = aligns[0] ?? t0;
    const align1 =
      aligns[1] ??
      (rendererConfig.referencePeriodStart != null
        ? rendererConfig.referencePeriodStart
        : t0);

    const currentValues = this.alignSeriesOnTimeline(
      comparisonSeries.current.points,
      fullTimeline,
      align0
    );

    // Fill-backed derivation (refine: filled-bucket-null-styling §3 item 1):
    // computed from the PRE-mutation points array — the
    // `carryForwardCurrentCumulativeAtNow` mutation below fills aligned slots
    // in place and cannot hide the renderer fill source. Same alignment
    // window as the current series; one rule covers both fill sources.
    const fillBacked = this.computeFillBackedSlots(
      comparisonSeries.current.points,
      fullTimeline,
      align0
    );

    // Zero-backed derivation (refine: zero-increment-as-gap §2 item 2): same
    // PRE-mutation points array and alignment windows as the fill masks —
    // the carry-forward mutation below cannot hide a zero-increment source.
    const zeroBacked = this.computeZeroBackedSlots(
      comparisonSeries.current.points,
      fullTimeline,
      align0
    );
    const zeroBackedRef = comparisonSeries.reference
      ? this.computeZeroBackedSlots(
          comparisonSeries.reference.points,
          fullTimeline,
          align1
        )
      : new Array<boolean>(fullTimeline.length).fill(false);

    const referenceValues = comparisonSeries.reference
      ? this.alignSeriesOnTimeline(
          comparisonSeries.reference.points,
          fullTimeline,
          align1
        )
      : new Array(fullTimeline.length).fill(null);

    const w0Start = rendererConfig.currentWindowStartMs;
    const w0End = rendererConfig.currentWindowEndMs;
    const firstAlignStart = rendererConfig.windowAlignStartsMs?.[0];
    if (
      w0Start != null &&
      w0End != null &&
      firstAlignStart !== undefined
    ) {
      carryForwardCurrentCumulativeAtNow(
        currentValues,
        fullTimeline,
        nowMs,
        firstAlignStart,
        w0Start,
        w0End,
        comparisonSeries.aggregation ?? "day",
        rendererConfig.haTimeZone ?? "UTC"
      );
    }

    const contextSeries =
      comparisonSeries.context?.map((ctx, idx) => ({
        name: ctx.periodLabel,
        values: this.alignSeriesOnTimeline(
          ctx.points,
          fullTimeline,
          aligns[idx + 2] ?? t0
        )
      })) ?? [];

    const hash = JSON.stringify({
      c: currentValues,
      // Fill-provenance key (refine: filled-bucket-null-styling §3 item 3):
      // a value-preserving provenance flip between reloads (same aligned
      // values, different fill-backed slots) must still re-render.
      f: fillBacked,
      // Zero-provenance keys (refine: zero-increment-as-gap §2 item 3): same
      // rule — a value-preserving zeroIncrement flip must force a re-render.
      z: zeroBacked,
      zr: zeroBackedRef,
      r: referenceValues,
      x: contextSeries,
      cfg: rendererConfig,
      theme
    });

    if (this.lastHash === hash) {
      return;
    }
    this.lastHash = hash;

    this.lastSyncedGridTop = undefined;
    this.lastSyncedMinHeightTotalPx = undefined;
    this.container.style.minHeight = '';

    const option = this.buildOption(
      currentValues,
      referenceValues,
      contextSeries,
      fullTimeline,
      rendererConfig,
      labels,
      theme,
      fillBacked,
      zeroBacked,
      zeroBackedRef
    );

    this.instance.setOption(option, { notMerge: true });
  }
}
