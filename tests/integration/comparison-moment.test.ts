/**
 * T-005 — single comparison moment (issue #87, solution (d)).
 *
 * Structural equality: panel == today-slot reference dot == tooltip reference
 * row == delta-segment endpoint, in (a) stale-data and (b) fresh-data
 * skewed-grid shapes; reference-hole suppression; the renderer-level
 * containment read (T-011's test home); preview gap-parity (brief §4.4).
 *
 * Fixtures run through the production pipeline (`buildReadyState`), so the
 * panel anchor reads whatever summary rule the pipeline currently implements.
 * That is the red premise: today the pipeline anchors at the retired ≤-match
 * read, which diverges from the renderer's today-slot containment read on
 * these fixtures — the #87 bug. T-011/T-012 flip the panel-anchor leg green
 * by switching the pipeline's anchor to the same containment read; no fixture
 * re-pin is needed because the summary is computed, not frozen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import "../helpers/setup-dom";

// Capture the ECharts option the card's renderer pushes via setOption
// (T-001 pattern: `vi.hoisted` runs before the hoisted imports).
const { setOptionMock, onMock, offMock, resizeMock, disposeMock } = vi.hoisted(
  () => ({
    setOptionMock: vi.fn(),
    onMock: vi.fn(),
    offMock: vi.fn(),
    resizeMock: vi.fn(),
    disposeMock: vi.fn()
  })
);

vi.mock("echarts/core", () => ({
  init: vi.fn(() => ({
    setOption: setOptionMock,
    resize: resizeMock,
    dispose: disposeMock,
    on: onMock,
    off: offMock
  })),
  use: vi.fn()
}));

import "../../src/index";
import type { HomeAssistant } from "../../src/ha-types";
import type {
  ChartRendererConfig,
  ComparisonSeries,
  ReadyState,
  ResolvedWindow
} from "../../src/card/types";
import {
  buildReadyState,
  type ChartTimeline,
  type ReadyStateOptions
} from "../../src/card/pipeline/ready-state-builder";
import type {
  LocalizeFunction,
  ResolvedLocale
} from "../../src/card/localize";
import { EChartsRenderer } from "../../src/card/echarts-renderer";
import { referenceCumulativeAtComparisonMoment } from "../../src/card/timeline/reference-alignment";

type EnergyHorizonCardEl = import("../../src/card/cumulative-comparison-chart").EnergyHorizonCard & {
  setConfig: (c: unknown) => void;
  hass: HomeAssistant;
  _state: unknown;
  updateComplete: Promise<boolean>;
};

const dayMs = 86400000;
const hourMs = 3600000;

// Window geometry — T-001's proven shape: current window Jan 1 → Jan 5 2026,
// closed full reference year 2025, shared axis = 365 daily slots from
// 2026-01-01. Row labels resolve to the concrete names "2026"/"2025".
const CUR_START = Date.UTC(2026, 0, 1);
const CUR_END = Date.UTC(2026, 0, 5);
const REF_START = Date.UTC(2025, 0, 1);
const REF_END = Date.UTC(2025, 11, 31, 23, 59, 59, 999);

// "now" = 2026-01-03 12:00 UTC → today slot 2 (the open day).
const FAKE_NOW = Date.UTC(2026, 0, 3, 12);
const TODAY_SLOT = 2;

const WINDOWS: ResolvedWindow[] = [
  {
    index: 0,
    id: "cur",
    role: "current",
    start: new Date(CUR_START),
    end: new Date(CUR_END),
    aggregation: "day"
  },
  {
    index: 1,
    id: "ref",
    role: "reference",
    start: new Date(REF_START),
    end: new Date(REF_END),
    aggregation: "day"
  }
];

const CHART_TIME: ChartTimeline = {
  timeline: Array.from({ length: 365 }, (_, i) => CUR_START + i * dayMs),
  alignStartsMs: [CUR_START, REF_START],
  forecastPeriodBuckets: 5
};

const RESOLVED: ResolvedLocale = {
  language: "en",
  numberFormat: "language",
  timeZone: "UTC"
};

// The numeric pipeline is language-neutral; the stub keeps the FR-002
// signature honest without pulling the translation dictionaries in.
const localize: LocalizeFunction = (key) => key;

/** Full reference-year points (boundary-exact), values 5/15/25/35. */
function refPoints(values: number[]): Array<{ timestamp: number; value: number }> {
  return values.map((value, i) => ({
    timestamp: REF_START + i * dayMs,
    value
  }));
}

// (a) stale data: the current series has points only for the closed slots
// 0-1; "now" = slot 2 open. The renderer carry-forwards 20 into slot 2.
function staleSeries(): ComparisonSeries {
  return {
    current: {
      points: [
        { timestamp: CUR_START, value: 10 },
        { timestamp: CUR_START + dayMs, value: 20 }
      ],
      unit: "kWh",
      periodLabel: "2026",
      total: 20
    },
    reference: {
      points: refPoints([5, 15, 25, 35]),
      unit: "kWh",
      periodLabel: "2025",
      total: 35
    },
    aggregation: "day",
    time_zone: "UTC"
  };
}

// (b) fresh data, skewed grid: a leading gap (no slot-0 point) plus in-slot
// timestamp skew — the reference points sit 9h into their slots, the current
// points 6h in. The retired ≤-match rule reads refSlot1 (15) here (the skew
// pushes the `ref.ts + offset <= lastCurrent.ts` comparison back one slot),
// while slot containment reads refSlot2 (25): the second #87 divergence
// mechanism, independent of plain staleness.
function skewedSeries(): ComparisonSeries {
  return {
    current: {
      points: [
        { timestamp: CUR_START + dayMs + 6 * hourMs, value: 10 },
        { timestamp: CUR_START + 2 * dayMs + 6 * hourMs, value: 20 }
      ],
      unit: "kWh",
      periodLabel: "2026",
      total: 20
    },
    reference: {
      points: [
        { timestamp: REF_START + 9 * hourMs, value: 5 },
        { timestamp: REF_START + dayMs + 9 * hourMs, value: 15 },
        { timestamp: REF_START + 2 * dayMs + 9 * hourMs, value: 25 },
        { timestamp: REF_START + 3 * dayMs + 9 * hourMs, value: 35 }
      ],
      unit: "kWh",
      periodLabel: "2025",
      total: 35
    },
    aggregation: "day",
    time_zone: "UTC"
  };
}

// Reference hole AT the today slot: no reference point falls in slot 2's
// range (points at slots 0, 1, 3). The current series matches (a).
function holeSeries(): ComparisonSeries {
  const stale = staleSeries();
  return {
    ...stale,
    reference: {
      ...stale.reference!,
      points: [
        { timestamp: REF_START, value: 5 },
        { timestamp: REF_START + dayMs, value: 15 },
        { timestamp: REF_START + 3 * dayMs, value: 35 }
      ],
      total: 40
    }
  };
}

// Interior gap at slot 1 (Jan 2): the live current series and the preview
// snapshot mirror the shape so gap-parity is observable on both sides.
function gapSeries(): ComparisonSeries {
  return {
    current: {
      points: [
        { timestamp: CUR_START, value: 10 },
        { timestamp: CUR_START + 2 * dayMs, value: 30 }
      ],
      unit: "kWh",
      periodLabel: "2026",
      total: 30
    },
    reference: {
      points: refPoints([5, 15, 25, 35]),
      unit: "kWh",
      periodLabel: "2025",
      total: 35
    },
    aggregation: "day",
    time_zone: "UTC"
  };
}

// Preview snapshot of the gap scenario (909 shift −1): the shifted current
// window Jan 1 → Jan 5 2025 carries the same interior gap (slot 1), the
// shifted reference is the closed full year 2024.
const PREV_CUR_START = Date.UTC(2025, 0, 1);
const PREV_CUR_END = Date.UTC(2025, 0, 5);
const PREV_REF_START = Date.UTC(2024, 0, 1);
const PREV_REF_END = Date.UTC(2024, 11, 31, 23, 59, 59, 999);

function gapStateWithPreview(): ReadyState {
  const opts: Omit<ReadyStateOptions, "rawUnit" | "now"> = {
    preview: {
      shift: -1,
      series: {
        current: {
          points: [
            { timestamp: PREV_CUR_START, value: 8 },
            { timestamp: PREV_CUR_START + 2 * dayMs, value: 24 }
          ],
          unit: "kWh",
          periodLabel: "2025",
          total: 24
        },
        reference: {
          points: [
            { timestamp: PREV_REF_START, value: 4 },
            { timestamp: PREV_REF_START + dayMs, value: 8 }
          ],
          unit: "kWh",
          periodLabel: "2024",
          total: 8
        },
        aggregation: "day",
        time_zone: "UTC"
      },
      windows: [
        {
          index: 0,
          id: "pcur",
          role: "current",
          start: new Date(PREV_CUR_START),
          end: new Date(PREV_CUR_END),
          aggregation: "day"
        },
        {
          index: 1,
          id: "pref",
          role: "reference",
          start: new Date(PREV_REF_START),
          end: new Date(PREV_REF_END),
          aggregation: "day"
        }
      ],
      chartTime: {
        timeline: Array.from({ length: 365 }, (_, i) => PREV_REF_START + i * dayMs),
        alignStartsMs: [PREV_CUR_START, PREV_REF_START],
        forecastPeriodBuckets: 5,
        tailLabelFromIndex: 365
      }
    }
  };
  return buildState(gapSeries(), opts);
}

/** Runs the production pipeline; the summary rule stays production's own. */
function buildState(
  series: ComparisonSeries,
  opts: Omit<ReadyStateOptions, "rawUnit" | "now"> = {}
): ReadyState {
  const state = buildReadyState(
    series,
    WINDOWS,
    {},
    CHART_TIME,
    RESOLVED,
    localize,
    { rawUnit: "kWh", now: new Date(FAKE_NOW), ...opts }
  );
  if (state.status !== "ready") {
    throw new Error(`expected a ready state, got "${state.status}"`);
  }
  return state;
}

// ── extraction helpers ──────────────────────────────────────────────────────

async function renderCard(
  state: ReadyState,
  previewShift: number
): Promise<{ el: EnergyHorizonCardEl; option: any }> {
  const callIndex = setOptionMock.mock.calls.length;
  const el = document.createElement("energy-horizon-card") as EnergyHorizonCardEl;
  document.body.appendChild(el);
  el.setConfig({
    type: "custom:energy-horizon-card",
    entity: "sensor.energy",
    comparison_preset: "year_over_year"
  });
  el.hass = {
    language: "en",
    locale: { language: "en", number_format: "language" },
    config: { time_zone: "UTC" },
    states: {
      "sensor.energy": {
        state: "20",
        attributes: { friendly_name: "Energy", unit_of_measurement: "kWh" }
      }
    },
    connection: { sendMessagePromise: async () => ({}) }
  } as HomeAssistant;
  if (previewShift !== 0) {
    (el as unknown as { previewShift: number }).previewShift = previewShift;
  }
  el._state = state;
  await el.updateComplete;
  return { el, option: setOptionMock.mock.calls[callIndex]![0] };
}

function findSeries(option: any, name: string): any {
  return option.series.find((s: any) => s.name === name);
}

function markPointY(entry: any): number | undefined {
  const dp = entry?.markPoint?.data?.[0];
  return dp?.coord?.[1];
}

/** The delta-segment endpoint y values (markLine data[1]); undefined = no segment. */
function deltaSegmentYs(solidCurrent: any): number[] | undefined {
  const seg = solidCurrent?.markLine?.data?.[1];
  if (!Array.isArray(seg)) return undefined;
  return seg.map((pt: any) => pt.coord?.[1]);
}

/** Calls the live tooltip formatter with axis params at the today slot. */
function tooltipHtmlAtTodaySlot(option: any): string {
  const formatter = option.tooltip.formatter as (params: unknown) => string;
  // Re-pin (refine filled-bucket-null-styling §4, hand-derived): under the
  // fill-backed split the current name has TWO series — A (null at
  // fill-backed slots) and the same-name carrier B (the carried value).
  // ECharts' axis tooltip collects BOTH same-name items at a slot
  // (probe-verified), so the helper mirrors that collection: one param per
  // same-name series, in series order (A before B). Pre-split shapes (no
  // carrier) yield exactly one current item — params unchanged for them.
  const currentFamily = option.series.filter((s: any) => s.name === "2026");
  const reference = findSeries(option, "2025");
  const params: any[] = currentFamily.map((s: any) => ({
    axisValue: TODAY_SLOT,
    dataIndex: TODAY_SLOT,
    seriesName: "2026",
    data: s.data[TODAY_SLOT]
  }));
  params.push({
    axisValue: TODAY_SLOT,
    dataIndex: TODAY_SLOT,
    seriesName: "2025",
    data: reference.data[TODAY_SLOT]
  });
  params.push({
    axisValue: TODAY_SLOT,
    dataIndex: 0,
    seriesName: "Current period forecast",
    data: currentFamily[0]?.data[TODAY_SLOT]
  });
  return formatter(params);
}

function tooltipValue(html: string, seriesName: string): number | undefined {
  const m = html.match(new RegExp(`${seriesName}: ([\\d.]+)`));
  return m?.[1] !== undefined ? Number(m[1]) : undefined;
}

function textOf(el: EnergyHorizonCardEl, selector: string): string | null {
  return el.shadowRoot?.querySelector(selector)?.textContent?.trim() ?? null;
}

function panelText(el: EnergyHorizonCardEl): string | null {
  return textOf(el, ".ebc-value-num--reference");
}

const fmt2 = (v: number) =>
  new Intl.NumberFormat("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(v);

// ── tests ───────────────────────────────────────────────────────────────────

describe("single comparison moment (issue #87, solution (d))", () => {
  beforeEach(() => {
    setOptionMock.mockClear();
    onMock.mockClear();
    offMock.mockClear();
    resizeMock.mockClear();
    disposeMock.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Panel == today-slot reference dot == tooltip reference row == delta-segment
   * endpoint. Red premise: the pipeline's ≤-match panel anchor diverges from
   * the renderer's containment read (segment endpoint and tooltip row follow
   * the panel anchor while patch #1/#2 are live). Green from T-012/T-013: the
   * pipeline anchor switches to the same containment read.
   */
  async function assertSingleMoment(
    el: EnergyHorizonCardEl,
    option: any,
    expectedRefY: number
  ): Promise<void> {
    const current = findSeries(option, "2026");
    const reference = findSeries(option, "2025");

    // The open today slot carries the current cumulative (carry-forward on
    // the stale shape; the real in-slot point on the skewed shape). Re-pin
    // (refine filled-bucket-null-styling §4, hand-derived): under the split
    // the moment value lives in the current-name FAMILY — A carries it when
    // the today slot holds a real point (case (b): a real in-slot point is
    // never moved off A), or A is null (fill-backed slot) and the same-name
    // carrier B holds [TODAY_SLOT, 20] (case (a)). The family carries the
    // moment exactly once — no duplication.
    const currentFamily = option.series.filter((s: any) => s.name === "2026");
    const carriedMoments = currentFamily
      .map((s: any) => s.data[TODAY_SLOT])
      .filter((d: any) => Array.isArray(d));
    expect(carriedMoments).toEqual([[TODAY_SLOT, 20]]);

    // The reference dot sits on the reference line at the today slot: the
    // containment read (25 on both shapes).
    const dotY = markPointY(reference);
    expect(dotY).toBe(expectedRefY);

    // The delta segment spans the two dots; its reference-side endpoint is
    // the dot's y — one moment, one value.
    const segYs = deltaSegmentYs(current);
    expect(segYs).toContain(20);
    expect(segYs).toContain(dotY);

    // The tooltip reference row reads the same value (the panel anchor while
    // patch #2 is live; the item's own value after T-015).
    const html = tooltipHtmlAtTodaySlot(option);
    expect(tooltipValue(html, "2025")).toBe(dotY);
    // Keep-green: the forecast row is omitted at the today slot → exactly
    // two rows (brief §7).
    expect((html.match(/class="tooltip-row"/g) ?? []).length).toBe(2);

    // The panel (DOM) reads the same moment.
    expect(panelText(el)).toBe(fmt2(expectedRefY));
  }

  it("(a) stale data: panel == dot == tooltip == segment endpoint at the today slot", async () => {
    vi.spyOn(Date, "now").mockReturnValue(FAKE_NOW);
    const { el, option } = await renderCard(buildState(staleSeries()), 0);
    await assertSingleMoment(el, option, 25);
    document.body.removeChild(el);
  });

  it("(b) fresh data, skewed grid: the containment read wins over the ≤-match drift", async () => {
    vi.spyOn(Date, "now").mockReturnValue(FAKE_NOW);
    const { el, option } = await renderCard(buildState(skewedSeries()), 0);
    await assertSingleMoment(el, option, 25);
    document.body.removeChild(el);
  });

  it("reference hole at the today slot: no segment, current dot drawn, placeholders, tooltip row skipped", async () => {
    vi.spyOn(Date, "now").mockReturnValue(FAKE_NOW);
    const { el, option } = await renderCard(buildState(holeSeries()), 0);
    const current = findSeries(option, "2026");
    const reference = findSeries(option, "2025");

    // No reference point in the today slot's range → no reference dot.
    expect(markPointY(reference)).toBeUndefined();
    // The current dot is still drawn (the suppression edge keeps it —
    // echarts-renderer.ts:1272-1286).
    expect(markPointY(current)).toBe(20);
    // The full-height today guide remains.
    expect(current.markLine?.data?.[0]?.xAxis).toBe(TODAY_SLOT);

    // No delta segment: with no reference at the moment, the null/epsilon
    // guards (:1252-1255) suppress it. Red: the ≤-match panel anchor leaks
    // 15 into the segment.
    expect(deltaSegmentYs(current)).toBeUndefined();

    // Panel + chip degrade to placeholders (the comparison-moment read is
    // undefined on the hole). Red: numeric ≤-match values.
    expect(panelText(el)).toBe("—");
    expect(textOf(el, ".ebc-delta-abs")).toBe("--- kWh");
    expect(textOf(el, ".ebc-delta-pct")).toBe("--- %");

    // Tooltip: no reference row — the item value is null, so the row is
    // skipped; the ≤-match panel value must not leak. Red: "2025: 15.00 kWh".
    const html = tooltipHtmlAtTodaySlot(option);
    expect(tooltipValue(html, "2025")).toBeUndefined();
    expect(tooltipValue(html, "2026")).toBe(20);
    expect((html.match(/class="tooltip-row"/g) ?? []).length).toBe(1);

    document.body.removeChild(el);
  });

  it("containment read (T-011's test home): helper == the renderer's today-slot reference read", async () => {
    // T-011 retarget: the shared containment helper (reference-alignment.ts)
    // is exported and the assertion targets it directly — helper output ==
    // renderer read (same-function guarantee, D1). The panel-anchor leg
    // (panel == helper output) flips green with T-012, when the pipeline
    // switches its anchor to this helper; the structural-equality tests above
    // pin that leg in the meantime.
    vi.spyOn(Date, "now").mockReturnValue(FAKE_NOW);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const renderer = new EChartsRenderer(container);
    // `alignSeriesOnTimeline` is private (echarts-renderer.ts:463); the red
    // phase reached it via the existing vi.spyOn precedent
    // (echarts-renderer.test.ts:3108). The helper is now the direct target.
    const alignSpy = vi.spyOn(renderer as any, "alignSeriesOnTimeline");

    const cfg: ChartRendererConfig = {
      primaryColor: "#00ADEF",
      fillCurrent: true,
      fillReference: false,
      fillCurrentOpacity: 40,
      fillReferenceOpacity: 40,
      fillCurrentGradient: false,
      fillReferenceGradient: false,
      connectNulls: true,
      comparisonMode: "year_over_year",
      language: "en-US",
      numberLocale: "en-US",
      xAxisLabelLocale: "en-US",
      precision: 1,
      forecastLabel: "Current period forecast",
      showForecast: false,
      showLegend: false,
      unit: "kWh",
      periodLabel: "",
      haTimeZone: "UTC",
      primaryAggregation: "day",
      mergedDurationMs: dayMs * 365,
      windowAlignStartsMs: [CUR_START, REF_START],
      currentWindowStartMs: CUR_START,
      currentWindowEndMs: CUR_END
    };
    renderer.update(
      skewedSeries(),
      CHART_TIME.timeline,
      cfg,
      { current: "2026", reference: "2025" }
    );

    // Call order: current (align0), then reference (align1).
    const refAligned = (alignSpy.mock.results[1] as { value: unknown }).value as (
      | number
      | null
    )[];
    // Containment: slot 2 reads the reference point inside the slot's
    // absolute range — 25. The retired ≤-match rule reads 15 on this fixture
    // (in-slot skew + leading gap), which is the divergence the structural
    // tests pin.
    expect(refAligned[TODAY_SLOT]).toBe(25);

    // The shared helper (T-011) reads the same slot the same way: the
    // comparison moment (FAKE_NOW → slot 2) aligned to the reference series'
    // window start.
    const helperRead = referenceCumulativeAtComparisonMoment(
      skewedSeries().reference!.points,
      CHART_TIME.timeline,
      FAKE_NOW,
      REF_START
    );
    expect(helperRead).toBe(25);
    // Same-function guarantee (D1): helper output == renderer read.
    expect(helperRead).toBe(refAligned[TODAY_SLOT]);

    // The read propagates to the reference dot.
    const option =
      setOptionMock.mock.calls[setOptionMock.mock.calls.length - 1]![0] as any;
    expect(markPointY(findSeries(option, "2025"))).toBe(25);

    alignSpy.mockRestore();
    renderer.destroy();
    document.body.removeChild(container);
  });

  it("preview renders the gap identically to live; now-anchored elements stay disabled", async () => {
    // Brief §4.4: the preview renders gaps identically to the live view (same
    // fill); only the now-anchored elements remain disabled (today marker,
    // delta segment, forecast line) — already the case via todaySlotIndex = −1.
    vi.spyOn(Date, "now").mockReturnValue(FAKE_NOW);
    const state = gapStateWithPreview();

    // Live: the interior gap slot is fill-backed — under the split (refine
    // filled-bucket-null-styling §4, hand-derived re-pin) A nulls it and the
    // same-name carrier B holds the carry-forward flat value.
    const live = await renderCard(state, 0);
    const liveCurrent = findSeries(live.option, "2026");
    const liveCarrier = live.option.series.find(
      (s: any) => s.name === "2026" && s !== liveCurrent
    );
    expect(liveCurrent.data[1]).toBeNull();
    expect(liveCarrier?.data[1]).toEqual([1, 10]);

    // Preview: the same fill on the shifted series — parity. series[0] is A,
    // series[1] the carrier (pushed immediately after A), series[2] the
    // reference.
    const preview = await renderCard(state, -1);
    const previewCurrent = preview.option.series[0];
    const previewCarrier = preview.option.series[1];
    expect(previewCurrent.data[1]).toBeNull();
    expect(previewCarrier?.data[1]).toEqual([1, 8]);

    // Parity: the gap slot is filled in both views (each view's own
    // held-flat value — the rule, not the number, is what must match). The
    // parity target is the carrier: the fill rule, not A's null.
    expect(liveCarrier?.data[1]).not.toBeNull();
    expect(previewCarrier?.data[1]).not.toBeNull();

    // Now-anchored elements stay disabled in preview: no today guide, no
    // dots, and no forecast/dashed series (todaySlotIndex = −1, preview
    // branch returns before the dashed overlay). Markers stay on A — the
    // reads below target A (series[0]).
    expect(previewCurrent.markLine).toBeUndefined();
    expect(previewCurrent.markPoint).toBeUndefined();
    // Re-pin (hand-derived): 3 = current A + carrier B + reference — the
    // interior fill-backed gap engages the split in preview too (§4 :623);
    // the pre-split count was 2 (current + reference).
    expect(preview.option.series).toHaveLength(3);
    expect(
      preview.option.series.some((s: any) =>
        String(s.name).includes("(dashed)")
      )
    ).toBe(false);

    document.body.removeChild(live.el);
    document.body.removeChild(preview.el);
  });
});