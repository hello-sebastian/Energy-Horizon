/**
 * T-008 — synthetic regression for issue #87 (delta-line-glitch), solution (d).
 *
 * Reproduces the #87 symptom shape from synthetic LTS rows that preserve the
 * repro's numeric relationships (brief §7): weekly buckets, a 5-bucket LTS
 * hole, a negative-`change` meter-reset row inside the today bucket, and a
 * reference feed with its own missing week. No verbatim reporter payload —
 * the real reported payload now backs a tracked current-version regression
 * (`issue-87-real-payload.test.ts`, owner decision 2026-12-15: the reported
 * data is not private); the pre-(d) env-gated repro it replaces was removed.
 *
 * Red premise: the pipeline anchors the panel reference with the retired
 * ≤-match read (aligned to the last CURRENT point — here 6 weeks before the
 * today slot), while the chart's reference dot reads the today slot by
 * containment. Post-(d) the pipeline reads the same today-slot containment
 * as the renderer, so the panel == dot assertions flip green with no fixture
 * edits (the summary is computed, not frozen — same premise as T-005).
 */
import { describe, it, expect } from "vitest";
import { mapLtsResponseToCumulativeSeries } from "../../src/card/ha-api";
import {
  assembleComparisonSeries,
  buildReadyState,
  type ChartTimeline
} from "../../src/card/pipeline/ready-state-builder";
import {
  buildChartTimeline,
  carryForwardCurrentCumulativeAtNow,
  findNowSlotIndexOnComparisonAxis
} from "../../src/card/timeline";
import type {
  ComparisonSeries,
  LtsStatisticPoint,
  ResolvedWindow,
  TimeSeriesPoint
} from "../../src/card/types";
import type { LocalizeFunction, ResolvedLocale } from "../../src/card/localize";

const TZ = "UTC";
const ENTITY = "sensor.test_energy";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Window geometry: 10 weekly slots each; the reference window starts exactly
// 52 weeks before the current one (2025-01-06 → 2026-01-05, both Mondays),
// so reference slot k aligns onto current slot k (align offset = 52 weeks).
const W0_START = Date.UTC(2026, 0, 5); // Monday
const W0_END = Date.UTC(2026, 2, 9); // slots: Jan 5 … Mar 9 (10 weekly slots)
const W1_START = Date.UTC(2025, 0, 6); // Monday, 52 weeks earlier
const W1_END = Date.UTC(2025, 2, 10);

// "now" = 2026-03-04 12:00 UTC → inside weekly bucket slot 8 (Mar 2 → Mar 9).
const NOW_MS = Date.UTC(2026, 2, 4, 12);
const TODAY_SLOT = 8;

const WINDOWS: ResolvedWindow[] = [
  {
    index: 0,
    id: "cur",
    role: "current",
    start: new Date(W0_START),
    end: new Date(W0_END),
    aggregation: "week"
  },
  {
    index: 1,
    id: "ref",
    role: "reference",
    start: new Date(W1_START),
    end: new Date(W1_END),
    aggregation: "week"
  }
];

const RESOLVED: ResolvedLocale = {
  language: "en",
  numberFormat: "language",
  timeZone: "UTC"
};

// The numeric pipeline is language-neutral; the stub keeps the FR-002
// signature honest without pulling the translation dictionaries in.
const localize: LocalizeFunction = (key) => key;

/** A `change` (total_increasing) LTS row at weekly slot k of `windowStart`. */
function row(windowStart: number, slot: number, change: number): LtsStatisticPoint {
  return {
    start: new Date(windowStart + slot * WEEK_MS).toISOString(),
    change,
    unit_of_measurement: "kWh"
  };
}

// Current feed: 3 real buckets (cumulative 10/25/45), a 5-bucket LTS hole
// (slots 3–7), then a meter-reset row (change < 0 → skipped by
// normalizePoints) inside the today bucket (slot 8). The normalized series
// ends 6 weeks before "now" — the #87 data condition.
const CURRENT_ROWS: LtsStatisticPoint[] = [
  row(W0_START, 0, 10),
  row(W0_START, 1, 15),
  row(W0_START, 2, 20),
  row(W0_START, 8, -500)
];

// Reference feed with its own artifact: a missing week (slot 5) inside an
// otherwise-uniform 12/bucket series (cumulative 12/24/36/48/60, hole,
// 72/84/96).
const REFERENCE_ROWS: LtsStatisticPoint[] = [
  row(W1_START, 0, 12),
  row(W1_START, 1, 12),
  row(W1_START, 2, 12),
  row(W1_START, 3, 12),
  row(W1_START, 4, 12),
  // slot 5 (2025-02-10): missing — the reference feed's own gap
  row(W1_START, 6, 12),
  row(W1_START, 7, 12),
  row(W1_START, 8, 12)
];

/**
 * Slot-containment read (T-011's seam): the point whose timestamp falls in
 * [slotStart, slotNextStart) mapped onto the axis through `alignStartMs` —
 * the renderer's alignSeriesOnTimeline half-open rule. Post-(d) the panel
 * anchor must share this read with the chart.
 */
function readAtSlot(
  points: TimeSeriesPoint[],
  timeline: number[],
  alignStartMs: number,
  slotIndex: number
): number | null {
  const t0 = timeline[0];
  const slotStart = timeline[slotIndex];
  if (t0 == null || slotStart == null) return null;
  const slotDuration =
    timeline.length > 1
      ? (timeline[timeline.length - 1] ?? 0) - (timeline[timeline.length - 2] ?? 0)
      : WEEK_MS;
  const from = alignStartMs + (slotStart - t0);
  const to =
    slotIndex + 1 < timeline.length
      ? alignStartMs + ((timeline[slotIndex + 1] ?? slotStart + slotDuration) - t0)
      : from + slotDuration;
  const hit = points.find((p) => p.timestamp >= from && p.timestamp < to);
  return hit ? hit.value : null;
}

interface Fixture {
  chartTime: ChartTimeline;
  series: ComparisonSeries;
  currentPoints: TimeSeriesPoint[];
  referencePoints: TimeSeriesPoint[];
}

/** Real normalization + real assembly + the production panel consumer. */
function buildFixture(): Fixture {
  const current = mapLtsResponseToCumulativeSeries(
    { results: { [ENTITY]: CURRENT_ROWS } },
    ENTITY,
    "2026"
  );
  const reference = mapLtsResponseToCumulativeSeries(
    { results: { [ENTITY]: REFERENCE_ROWS } },
    ENTITY,
    "2025"
  );
  expect(current, "current series maps").toBeDefined();
  expect(reference, "reference series maps").toBeDefined();

  const chartTime = buildChartTimeline(WINDOWS, TZ);
  const series = assembleComparisonSeries(
    [current, reference],
    WINDOWS,
    "week",
    TZ,
    "kWh"
  );
  return {
    chartTime,
    series,
    currentPoints: current!.points,
    referencePoints: reference!.points
  };
}

function panelSummary(fx: Fixture) {
  const state = buildReadyState(
    fx.series,
    WINDOWS,
    {},
    fx.chartTime,
    RESOLVED,
    localize,
    { rawUnit: "kWh", now: new Date(NOW_MS) }
  );
  if (state.status !== "ready") {
    throw new Error(`expected a ready state, got "${state.status}"`);
  }
  return state.summary;
}

describe("issue #87 — synthetic delta-line-glitch regression (solution d)", () => {
  it("fixture: the reset row is skipped and the current series ends 6 weeks before the today slot", () => {
    const fx = buildFixture();
    // normalizePoints skips the negative-change reset row → 3 real points.
    expect(fx.currentPoints).toHaveLength(3);
    const lastTs = fx.currentPoints[fx.currentPoints.length - 1]!.timestamp;
    expect(lastTs).toBe(W0_START + 2 * WEEK_MS);

    // …ending BEFORE the today slot (slot 8) — the #87 data condition that
    // makes the ≤-match panel anchor drift weeks early.
    const todaySlotIndex = findNowSlotIndexOnComparisonAxis(
      fx.chartTime.timeline,
      W0_START,
      W0_END,
      "week",
      TZ,
      NOW_MS
    );
    expect(todaySlotIndex).toBe(TODAY_SLOT);
    expect(lastTs < fx.chartTime.timeline[TODAY_SLOT]!).toBe(true);
  });

  it("fixture: the reference feed's own missing week survives as a hole at slot 5", () => {
    const fx = buildFixture();
    const align1 = fx.chartTime.alignStartsMs[1]!;
    const refAligned = fx.chartTime.timeline.map((_, i) =>
      readAtSlot(fx.referencePoints, fx.chartTime.timeline, align1, i)
    );
    // The artifact stays a hole (the fix must not paper over it — brief §1),
    // between real buckets; the today-slot read is unaffected.
    expect(refAligned[4]).toBe(60);
    expect(refAligned[5]).toBeNull();
    expect(refAligned[6]).toBe(72);
  });

  it("chart side: carry-forward puts 45 on the today slot, containment reads 96 for the reference dot", () => {
    const fx = buildFixture();
    const { timeline, alignStartsMs: aligns } = fx.chartTime;
    const align0 = aligns[0]!;

    const currentAligned = timeline.map((_, i) =>
      readAtSlot(fx.currentPoints, timeline, align0, i)
    );
    carryForwardCurrentCumulativeAtNow(
      currentAligned,
      timeline,
      NOW_MS,
      align0,
      W0_START,
      W0_END,
      "week",
      TZ
    );
    // The open today bucket carries the last real value flat (45).
    expect(currentAligned[TODAY_SLOT]).toBe(45);

    // The reference dot reads the reference point contained in the today
    // slot — 96, six reference weeks past the ≤-match anchor.
    expect(readAtSlot(fx.referencePoints, timeline, aligns[1]!, TODAY_SLOT)).toBe(96);
  });

  it("panel == chart: the panel reference reads the SAME today slot as the dot (red: ≤-match reads 36)", () => {
    const fx = buildFixture();
    const summary = panelSummary(fx);

    // Root cause (brief §4.1): the panel must agree with the chart's
    // today-slot reference read (96). Pre-(d) the ≤-match anchor reads 36 —
    // the value aligned to the last CURRENT point (slot 2), 6 weeks before
    // the today slot: the #87 collision (segment drawn to 36 while the dot
    // sits at 96). Post-(d) both sides read slot 8.
    expect(summary.reference_cumulative).toBe(96);

    // User-visible delta: current dot (45) − today-slot reference (96) = −51.
    // Pre-(d): 45 − 36 = +9 — the sign flip the CHANGELOG migration note
    // records for the real #87 payload (+17.67% → negative).
    expect(summary.difference).toBe(-51);
  });
});
