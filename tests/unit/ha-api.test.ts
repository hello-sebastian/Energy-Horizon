import { DateTime } from "luxon";
import { describe, it, expect } from "vitest";
import {
  advanceSlotStartMs,
  buildChartTimeline,
  carryForwardCurrentCumulativeAtNow,
  countBucketsForWindow,
  findNowSlotIndexOnComparisonAxis,
  buildTimelineSlots
} from "../../src/card/timeline";
import {
  computeSummary,
  computeForecast,
  computeTextSummary,
  fullReferenceWindowRawTotal,
  mapLtsResponseToCumulativeSeries
} from "../../src/card/ha-api";
import { formatSigned } from "../../src/card/labels/signed-number";
import type {
  ComparisonSeries,
  CumulativeSeries,
  LtsStatisticsResponse,
  ResolvedWindow
} from "../../src/card/types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Punkty kumulacyjne z jawnym rawValue (computeForecast sumuje rawValue). */
function makeCumulativeFromTimestamps(
  timestamps: number[],
  rawEach: number
): CumulativeSeries {
  let running = 0;
  const points = timestamps.map((timestamp) => {
    running += rawEach;
    return { timestamp, value: running, rawValue: rawEach };
  });
  return {
    points,
    unit: "kWh",
    periodLabel: "test",
    total: running
  };
}

function makeCumulativeFromTimestampsRaws(
  timestamps: number[],
  raws: number[]
): CumulativeSeries {
  let running = 0;
  const points = timestamps.map((timestamp, i) => {
    const raw = raws[i] ?? 0;
    running += raw;
    return { timestamp, value: running, rawValue: raw };
  });
  return {
    points,
    unit: "kWh",
    periodLabel: "test",
    total: running
  };
}

function comparisonFrom(
  current: CumulativeSeries,
  reference?: CumulativeSeries
): ComparisonSeries {
  return {
    current,
    reference,
    aggregation: "day",
    time_zone: "UTC"
  };
}

function makeSeries(values: number[]): ComparisonSeries {
  const points = values.map((v, idx) => ({
    timestamp: idx,
    value: v
  }));

  return {
    current: {
      points,
      unit: "kWh",
      periodLabel: "Bieżący okres",
      total: points[points.length - 1]?.value ?? 0
    },
    aggregation: "day",
    time_zone: "UTC"
  };
}

describe("fullReferenceWindowRawTotal", () => {
  it("sums rawValue increments for the full reference window", () => {
    const pts = [
      { timestamp: 1, value: 1, rawValue: 1 },
      { timestamp: 2, value: 3, rawValue: 2 },
      { timestamp: 3, value: 6, rawValue: 3 }
    ];
    expect(fullReferenceWindowRawTotal(pts)).toBe(6);
  });
});

describe("computeForecast", () => {
  const T0 = Date.UTC(2024, 0, 1);

  // US1 — scenariusze 1–4 (progi procentowe)
  it("scenario 1: 2 completed buckets / 365 (pct < 0.05) → disabled", () => {
    const ts = [T0, T0 + DAY_MS, T0 + 2 * DAY_MS];
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, 1),
      makeCumulativeFromTimestamps(ts, 1)
    );
    expect(computeForecast(s, 365).enabled).toBe(false);
  });

  it("scenario 2: 4/30 buckets → enabled, confidence low", () => {
    const n = 5;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, 2),
      makeCumulativeFromTimestamps(
        Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS),
        2
      )
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.confidence).toBe("low");
  });

  it("scenario 3: 7/30 buckets → enabled, confidence medium", () => {
    const n = 8;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, 2),
      makeCumulativeFromTimestamps(
        Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS),
        2
      )
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.confidence).toBe("medium");
  });

  it("scenario 4: 13/30 buckets → enabled, confidence high", () => {
    const n = 14;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, 2),
      makeCumulativeFromTimestamps(
        Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS),
        2
      )
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.confidence).toBe("high");
  });

  // US1 — scenariusze 10–13 (strażniki)
  it("scenario 10: no reference series → disabled", () => {
    const ts = Array.from({ length: 6 }, (_, i) => T0 + i * DAY_MS);
    const s = comparisonFrom(makeCumulativeFromTimestamps(ts, 1));
    expect(computeForecast(s, 30).enabled).toBe(false);
  });

  it("scenario 11: periodTotalBuckets = 0 → disabled", () => {
    const ts = Array.from({ length: 6 }, (_, i) => T0 + i * DAY_MS);
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, 1),
      makeCumulativeFromTimestamps(
        Array.from({ length: 8 }, (_, i) => T0 + i * DAY_MS),
        1
      )
    );
    expect(computeForecast(s, 0).enabled).toBe(false);
  });

  it("scenario 12: B = 0 → disabled", () => {
    const n = 6;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS);
    const refRaws = Array.from({ length: n + 2 }, () => 0);
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, 1),
      makeCumulativeFromTimestampsRaws(refTs, refRaws)
    );
    expect(computeForecast(s, 30).enabled).toBe(false);
  });

  it("scenario 13: completedBuckets = 2 (< 3) → disabled", () => {
    const ts = [T0, T0 + DAY_MS, T0 + 2 * DAY_MS];
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, 1),
      makeCumulativeFromTimestamps(
        [T0, T0 + DAY_MS, T0 + 2 * DAY_MS, T0 + 3 * DAY_MS],
        1
      )
    );
    expect(computeForecast(s, 30).enabled).toBe(false);
  });

  describe("disabledReason", () => {
    it("insufficient_buckets when completedBuckets < 3", () => {
      const ts = [T0, T0 + DAY_MS, T0 + 2 * DAY_MS];
      const s = comparisonFrom(
        makeCumulativeFromTimestamps(ts, 1),
        makeCumulativeFromTimestamps(
          [T0, T0 + DAY_MS, T0 + 2 * DAY_MS, T0 + 3 * DAY_MS],
          1
        )
      );
      expect(computeForecast(s, 30).disabledReason).toBe(
        "insufficient_buckets"
      );
    });

    it("below_percent_threshold when pct < 0.05 (but ≥ 3 buckets)", () => {
      // 4 completed buckets out of 365 → pct ≈ 0.011 < 0.05
      const n = 5;
      const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
      const s = comparisonFrom(
        makeCumulativeFromTimestamps(ts, 1),
        makeCumulativeFromTimestamps(
          Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS),
          1
        )
      );
      expect(computeForecast(s, 365).disabledReason).toBe(
        "below_percent_threshold"
      );
    });

    it("no_reference when there is no reference series", () => {
      const ts = Array.from({ length: 6 }, (_, i) => T0 + i * DAY_MS);
      const s = comparisonFrom(makeCumulativeFromTimestamps(ts, 1));
      expect(computeForecast(s, 30).disabledReason).toBe("no_reference");
    });

    it("invalid_period when periodTotalBuckets is 0", () => {
      const ts = Array.from({ length: 6 }, (_, i) => T0 + i * DAY_MS);
      const s = comparisonFrom(
        makeCumulativeFromTimestamps(ts, 1),
        makeCumulativeFromTimestamps(
          Array.from({ length: 8 }, (_, i) => T0 + i * DAY_MS),
          1
        )
      );
      expect(computeForecast(s, 0).disabledReason).toBe("invalid_period");
    });

    it("zero_reference_in_range when B = 0", () => {
      const n = 6;
      const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
      const refTs = Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS);
      const refRaws = Array.from({ length: n + 2 }, () => 0);
      const s = comparisonFrom(
        makeCumulativeFromTimestamps(ts, 1),
        makeCumulativeFromTimestampsRaws(refTs, refRaws)
      );
      expect(computeForecast(s, 30).disabledReason).toBe(
        "zero_reference_in_range"
      );
    });

    it("is absent when the forecast is enabled", () => {
      const n = 14;
      const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
      const s = comparisonFrom(
        makeCumulativeFromTimestamps(ts, 2),
        makeCumulativeFromTimestamps(
          Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS),
          2
        )
      );
      const f = computeForecast(s, 30);
      expect(f.enabled).toBe(true);
      expect(f.disabledReason).toBeUndefined();
    });
  });

  // US2 — scenariusze 9 i 14
  it("scenario 9: gap in current series — split by time range, not index", () => {
    const curTs = [T0, T0 + 2 * DAY_MS, T0 + 4 * DAY_MS, T0 + 6 * DAY_MS];
    const curRaws = [1, 1, 1, 1];
    const refTs = Array.from({ length: 10 }, (_, i) => T0 + i * DAY_MS);
    const refRaws = Array.from({ length: 10 }, () => 1);
    const current = makeCumulativeFromTimestampsRaws(curTs, curRaws);
    const reference = makeCumulativeFromTimestampsRaws(refTs, refRaws);
    const s = comparisonFrom(current, reference);
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    const completedBuckets = 3;
    const cutoffTs =
      curTs[completedBuckets - 1]! - curTs[0]! + curTs[0]!;
    let expectedSplit = -1;
    for (let i = refTs.length - 1; i >= 0; i--) {
      if (refTs[i]! <= cutoffTs) {
        expectedSplit = i;
        break;
      }
    }
    expect(expectedSplit).toBe(4);
    const B = refRaws.slice(0, expectedSplit + 1).reduce((a, b) => a + b, 0);
    const A = curRaws.slice(0, completedBuckets).reduce((a, b) => a + b, 0);
    const rawTrend = A / B;
    const trend = Math.min(5, Math.max(0.2, rawTrend));
    const C = refRaws.slice(expectedSplit + 1).reduce((a, b) => a + b, 0);
    expect(f.forecast_total).toBeCloseTo(A + C * trend, 5);
  });

  // YoY regression: current in year N+1, reference in year N — alignment makes C > 0
  it("scenario YoY: different years (UTC) — alignment yields C > 0, forecast = A + C × trend", () => {
    const T_REF = Date.UTC(2024, 0, 1); // Jan 1, 2024
    const T_CUR = Date.UTC(2025, 0, 1); // Jan 1, 2025 (same day-of-year)
    const n = 15;
    const periodTotalBuckets = 30; // 14/30 ≥ 5% for guard
    const curTs = Array.from({ length: n }, (_, i) => T_CUR + i * DAY_MS);
    const refTs = Array.from({ length: 20 }, (_, i) => T_REF + i * DAY_MS);
    const curRaws = Array.from({ length: n }, () => 3);
    const refRaws = Array.from({ length: 20 }, () => 2);
    const current = makeCumulativeFromTimestampsRaws(curTs, curRaws);
    const reference = makeCumulativeFromTimestampsRaws(refTs, refRaws);
    const s = comparisonFrom(current, reference);
    const f = computeForecast(s, periodTotalBuckets);
    expect(f.enabled).toBe(true);
    const completedBuckets = n - 1;
    const periodAlignMs = curTs[0]! - refTs[0]!;
    const cutoffTs = curTs[0]! + (curTs[completedBuckets - 1]! - curTs[0]!);
    let expectedSplit = -1;
    for (let i = refTs.length - 1; i >= 0; i--) {
      const refAlignedTs = refTs[i]! + periodAlignMs;
      if (refAlignedTs <= cutoffTs) {
        expectedSplit = i;
        break;
      }
    }
    expect(expectedSplit).toBeGreaterThanOrEqual(0);
    const B = refRaws.slice(0, expectedSplit + 1).reduce((a, b) => a + b, 0);
    const A = curRaws.slice(0, completedBuckets).reduce((a, b) => a + b, 0);
    const C = refRaws.slice(expectedSplit + 1).reduce((a, b) => a + b, 0);
    expect(C).toBeGreaterThan(0);
    const rawTrend = A / B;
    const trend = Math.min(5, Math.max(0.2, rawTrend));
    const expectedForecast = Math.max(
      A + C * trend,
      current.points[current.points.length - 1]?.value ?? 0
    );
    expect(f.forecast_total).toBeCloseTo(expectedForecast, 5);
  });

  // After alignment fix: ref timestamps in different year now align; split exists, forecast enabled
  it("scenario 14: ref in different year — after alignment split exists, forecast enabled", () => {
    const curTs = Array.from({ length: 5 }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from(
      { length: 8 },
      (_, i) => T0 + 400 * DAY_MS + i * DAY_MS
    );
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(curTs, 1),
      makeCumulativeFromTimestamps(refTs, 1)
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.forecast_total).toBeGreaterThanOrEqual(
      s.current.points[s.current.points.length - 1]?.value ?? 0
    );
  });

  // US3 — anomalia referencji (rawTrend poza [0.3, 3.3])
  it("scenario 5: rawTrend ≈ 4 → anomalousReference, confidence low, enabled", () => {
    const n = 14;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS);
    const curRaws = Array.from({ length: n }, () => 4);
    const refRaws = Array.from({ length: n + 2 }, () => 1);
    const s = comparisonFrom(
      makeCumulativeFromTimestampsRaws(ts, curRaws),
      makeCumulativeFromTimestampsRaws(refTs, refRaws)
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.anomalousReference).toBe(true);
    expect(f.confidence).toBe("low");
  });

  it("scenario 6: rawTrend = 0.2 → anomalousReference, confidence low, enabled", () => {
    const n = 14;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS);
    const curRaws = [2, ...Array.from({ length: n - 1 }, () => 0)];
    const refRaws = [...Array.from({ length: 10 }, () => 1), ...Array.from({ length: n + 2 - 10 }, () => 0)];
    const s = comparisonFrom(
      makeCumulativeFromTimestampsRaws(ts, curRaws),
      makeCumulativeFromTimestampsRaws(refTs, refRaws)
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.anomalousReference).toBe(true);
    expect(f.confidence).toBe("low");
  });

  it("scenario 7: rawTrend = 1.1 → no anomaly, confidence from pct (high)", () => {
    const n = 14;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS);
    const curEach = 11;
    const refEach = 10;
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(ts, curEach),
      makeCumulativeFromTimestamps(refTs, refEach)
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.anomalousReference).toBeFalsy();
    expect(f.confidence).toBe("high");
  });

  it("scenario 15: rawTrend = 3.3 boundary → not anomaly, confidence high", () => {
    const n = 14;
    const ts = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from({ length: n + 2 }, (_, i) => T0 + i * DAY_MS);
    // A = 33 (13 pierwszych bucketów), B = 10 — dokładnie 33/10 = 3.3 (granica: nie anomalia)
    const curRaws = [...Array.from({ length: 11 }, () => 3), 0, 0, 0];
    const refRaws = [...Array.from({ length: 10 }, () => 1), 0, 0, 0, 1, 1, 1];
    const s = comparisonFrom(
      makeCumulativeFromTimestampsRaws(ts, curRaws),
      makeCumulativeFromTimestampsRaws(refTs, refRaws)
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    expect(f.anomalousReference).toBeFalsy();
    expect(f.confidence).toBe("high");
  });

  // US4 — C = 0 (seria referencyjna kończy się na splitIdx)
  it("scenario 8: reference ends at splitIdx → C=0 → enabled, forecast_total ≥ A (clamped to last cumulative)", () => {
    const n = 14;
    const curTs = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from({ length: n - 1 }, (_, i) => T0 + i * DAY_MS);
    const rawEach = 2;
    const s = comparisonFrom(
      makeCumulativeFromTimestamps(curTs, rawEach),
      makeCumulativeFromTimestamps(refTs, rawEach)
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    const completedBuckets = n - 1;
    const A = completedBuckets * rawEach;
    const lastCumulative = (n - 1) * rawEach + rawEach; // last point = all raws including open bucket
    expect(f.forecast_total).toBeGreaterThanOrEqual(A);
    expect(f.forecast_total).toBeCloseTo(Math.max(A, lastCumulative), 5);
    expect(f.reference_total).toBeCloseTo(A, 5);
  });

  it("combined: C=0 and rawTrend≈4 → forecast_total ≥ A (clamped), anomalousReference, confidence low", () => {
    const n = 14;
    const curTs = Array.from({ length: n }, (_, i) => T0 + i * DAY_MS);
    const refTs = Array.from({ length: n - 1 }, (_, i) => T0 + i * DAY_MS);
    const curRaws = Array.from({ length: n }, () => 4);
    const refRaws = Array.from({ length: n - 1 }, () => 1);
    const s = comparisonFrom(
      makeCumulativeFromTimestampsRaws(curTs, curRaws),
      makeCumulativeFromTimestampsRaws(refTs, refRaws)
    );
    const f = computeForecast(s, 30);
    expect(f.enabled).toBe(true);
    const A = (n - 1) * 4;
    const lastCumulative = curRaws.reduce((a, b) => a + b, 0);
    expect(f.forecast_total).toBeGreaterThanOrEqual(A);
    expect(f.forecast_total).toBeCloseTo(Math.max(A, lastCumulative), 5);
    expect(f.anomalousReference).toBe(true);
    expect(f.confidence).toBe("low");
  });

  // Late-start regression (bug: late-start-forecast-miscalc): current series begins after
  // the reference (leading zero/missing buckets dropped by normalizePoints). Alignment must
  // use the window-start offset (alignOffsetMs), not the first data point, or the reference
  // split point drifts and the forecast is inflated.
  it("late-start current: forecast aligns by window start (alignOffsetMs), not first data point", () => {
    const T_REF = Date.UTC(2025, 9, 1); // Oct 1 2025
    const T_CUR = Date.UTC(2026, 9, 1); // Oct 1 2026
    const alignOffsetMs = T_CUR - T_REF; // window-start offset

    // Reference: 31 daily buckets from day 1, raw 1 each.
    const refTs = Array.from({ length: 31 }, (_, i) => T_REF + i * DAY_MS);
    const refRaws = Array.from({ length: 31 }, () => 1);
    const reference = makeCumulativeFromTimestampsRaws(refTs, refRaws);

    // Current: starts 13 days late (Oct 14), 12 buckets, raw 1 each.
    const curTs = Array.from({ length: 12 }, (_, i) => T_CUR + (13 + i) * DAY_MS);
    const curRaws = Array.from({ length: 12 }, () => 1);
    const current = makeCumulativeFromTimestampsRaws(curTs, curRaws);

    const s = comparisonFrom(current, reference);
    const periodTotalBuckets = 31;

    // Correct: window-start offset → split at ref i=23, B=24, A=11, C=7, trend=11/24.
    const f = computeForecast(s, periodTotalBuckets, alignOffsetMs);
    expect(f.enabled).toBe(true);
    expect(f.confidence).toBe("medium");
    expect(f.anomalousReference).toBeFalsy();
    const A = 11;
    const B = 24;
    const C = 7;
    const trend = Math.min(5, Math.max(0.2, A / B));
    const expected = Math.max(
      A + C * trend,
      current.points[current.points.length - 1]!.value
    );
    expect(f.forecast_total).toBeCloseTo(expected, 5);
    expect(f.forecast_total).toBeCloseTo(14.2083, 2);

    // Buggy (no offset): first-point offset drifts +13 days → split at i=10, B=11, C=20,
    // trend=1 → forecast inflated to 31.
    const fBuggy = computeForecast(s, periodTotalBuckets);
    expect(fBuggy.forecast_total).toBeCloseTo(31, 5);
    expect(f.forecast_total).toBeLessThan(fBuggy.forecast_total!);
  });
});

describe("computeForecast — forecast_gap_handling knob (issue #87, FR-901-C/D)", () => {
  const T0 = Date.UTC(2024, 0, 1);
  // Reference: 16 daily buckets, raw 2 — long enough for the split at any
  // cutoff below; same start as the current series (align offset 0).
  const ref = makeCumulativeFromTimestamps(
    Array.from({ length: 16 }, (_, i) => T0 + i * DAY_MS),
    2
  );

  /**
   * Appends gap-filled buckets in the data-layer's (d) shape: `rawValue: 0`,
   * cumulative held flat, `filled: true` provenance (plan §3, types.ts).
   */
  function withFilledBuckets(
    cur: CumulativeSeries,
    count: number
  ): CumulativeSeries {
    const last = cur.points[cur.points.length - 1]!;
    const held = last.value;
    const filled = Array.from({ length: count }, (_, i) => ({
      timestamp: last.timestamp + (i + 1) * DAY_MS,
      value: held,
      rawValue: 0,
      filled: true
    }));
    return { ...cur, points: [...cur.points, ...filled], total: held };
  }

  it(`"zero": filled buckets count toward completedBuckets/pct — activation flips (FR-901-C)`, () => {
    // 3 real points → completedBuckets = 2 < 3 → today's forecast is disabled.
    const real = makeCumulativeFromTimestamps(
      [T0, T0 + DAY_MS, T0 + 2 * DAY_MS],
      2
    );
    // Keep-green baseline: the real-only series is disabled today.
    expect(computeForecast(comparisonFrom(real, ref), 30).enabled).toBe(false);

    // "zero": 5 points → completedBuckets = 4, pct = 4/30 ≈ 0.133 ≥ 0.05
    // → the activation gate FR-901-C now passes; confidence stays "low"
    // (pct < 0.2, FR-901-D).
    const filledSeries = withFilledBuckets(real, 2);
    const f = computeForecast(comparisonFrom(filledSeries, ref), 30, undefined, "zero");
    expect(f.enabled).toBe(true);
    expect(f.confidence).toBe("low");
  });

  it(`"zero": filled buckets count — confidence shifts medium → high (FR-901-D)`, () => {
    // 8 real points → completedBuckets = 7, pct = 7/30 ≈ 0.233 → "medium"
    // today (the keep-green baseline).
    const real = makeCumulativeFromTimestamps(
      Array.from({ length: 8 }, (_, i) => T0 + i * DAY_MS),
      2
    );
    expect(computeForecast(comparisonFrom(real, ref), 30).confidence).toBe(
      "medium"
    );

    // "zero": 13 points → completedBuckets = 12, pct = 0.4 → "high".
    const filledSeries = withFilledBuckets(real, 5);
    const f = computeForecast(comparisonFrom(filledSeries, ref), 30, undefined, "zero");
    expect(f.enabled).toBe(true);
    expect(f.confidence).toBe("high");
  });

  it(`"ignore": filled buckets excluded — today's forecast exactly (zero regression)`, () => {
    const real = makeCumulativeFromTimestamps(
      Array.from({ length: 8 }, (_, i) => T0 + i * DAY_MS),
      2
    );
    const filledSeries = withFilledBuckets(real, 5);

    // "ignore" excludes the filled buckets → the result is byte-identical to
    // today's forecast over the real-only series (FR-901 zero regression).
    const today = computeForecast(comparisonFrom(real, ref), 30);
    const ignored = computeForecast(
      comparisonFrom(filledSeries, ref),
      30,
      undefined,
      "ignore"
    );
    expect(ignored).toEqual(today);
    expect(ignored.confidence).toBe("medium");

    // Same on the activation fixture: "ignore" keeps today's disabled result.
    const real3 = makeCumulativeFromTimestamps(
      [T0, T0 + DAY_MS, T0 + 2 * DAY_MS],
      2
    );
    const filled3 = withFilledBuckets(real3, 2);
    const ignored3 = computeForecast(
      comparisonFrom(filled3, ref),
      30,
      undefined,
      "ignore"
    );
    expect(ignored3).toEqual(computeForecast(comparisonFrom(real3, ref), 30));
    expect(ignored3.enabled).toBe(false);
    expect(ignored3.disabledReason).toBe("insufficient_buckets");
  });
});

describe("computeSummary", () => {
  // Issue #87 (d)/D5 deliberate re-pin (T-017): the reference read now comes
  // from the comparison-moment anchor (the ≤-match/offset read is retired —
  // anchor-less calls leave the reference fields undefined by design). For
  // this fixture the containment read returns the same value the old read did:
  // the moment (ts 1) falls in the last slot, whose reference point is ts 1.
  it("computes difference and percent when reference is available", () => {
    const current = makeSeries([10, 20]);
    const reference = makeSeries([5, 15]);

    const series: ComparisonSeries = {
      ...current,
      reference: reference.current
    };

    const summary = computeSummary(series, undefined, {
      timeline: [0, 1],
      comparisonMomentMs: 1,
      referenceAlignStartMs: 0
    });

    expect(summary.current_cumulative).toBe(20);
    expect(summary.reference_cumulative).toBe(15);
    expect(summary.difference).toBe(5);
    expect(summary.differencePercent).toBeCloseTo(33.33, 1);
  });

  // Issue #87 (d)/D5 deliberate re-pin (T-017): a reference shorter than the
  // comparison moment is a HOLE — the containment read returns undefined (the
  // panel shows its placeholder, the delta segment is suppressed per D7). The
  // pre-(d) ≤-match read returned the stale point from ts 1 (8) — exactly the
  // stale-value glitch class #87 fixes.
  it("reference hole at the comparison moment yields undefined (stale ≤-match retired)", () => {
    const current = makeSeries([5, 10, 15]);
    const reference = makeSeries([4, 8]);

    const series: ComparisonSeries = {
      ...current,
      reference: reference.current
    };

    const summary = computeSummary(series, undefined, {
      timeline: [0, 1, 2],
      comparisonMomentMs: 2,
      referenceAlignStartMs: 0
    });

    expect(summary.current_cumulative).toBe(15);
    expect(summary.reference_cumulative).toBeUndefined();
    expect(summary.difference).toBeUndefined();
    expect(summary.differencePercent).toBeUndefined();
  });

  // Late-start regression (bug: late-start-forecast-miscalc), re-pinned for
  // issue #87 (d)/D5 (T-017): the alignOffset ≤-match read is retired;
  // alignment is structural — the anchor carries the chart timeline
  // (window-start anchored), the comparison moment and the reference window's
  // align start, so a late-start current reads the reference at the same
  // calendar day (Oct 25) without any offset arithmetic.
  it("late-start current: the anchor's window-start alignment reads the reference 'to this day'", () => {
    const T_REF = Date.UTC(2025, 9, 1); // Oct 1 2025
    const T_CUR = Date.UTC(2026, 9, 1); // Oct 1 2026

    // Reference: 31 daily buckets from day 1, raw 1 each → cumulative 1..31.
    const refTs = Array.from({ length: 31 }, (_, i) => T_REF + i * DAY_MS);
    const reference = makeCumulativeFromTimestampsRaws(
      refTs,
      Array.from({ length: 31 }, () => 1)
    );

    // Current: starts 13 days late (Oct 14), 12 buckets, raw 1 each → cumulative 1..12.
    const curTs = Array.from({ length: 12 }, (_, i) => T_CUR + (13 + i) * DAY_MS);
    const current = makeCumulativeFromTimestampsRaws(
      curTs,
      Array.from({ length: 12 }, () => 1)
    );

    const series = comparisonFrom(current, reference);

    // The chart timeline the production anchor carries: the window-0 grid
    // (Oct 1..25), not the late-starting data timestamps.
    const chartTimeline = Array.from({ length: 25 }, (_, i) => T_CUR + i * DAY_MS);
    const summary = computeSummary(series, undefined, {
      timeline: chartTimeline,
      comparisonMomentMs: curTs[11]!,
      referenceAlignStartMs: T_REF
    });
    // Slot of Oct 25 → reference Oct 25 (i=24) → cumulative 25 — the old
    // offset read's "correct" value, now produced by the anchor, not arithmetic.
    expect(summary.current_cumulative).toBe(12);
    expect(summary.reference_cumulative).toBe(25);
    expect(summary.difference).toBe(-13);
    expect(summary.differencePercent).toBeCloseTo(-52, 1);

    // The retired mechanism: anchor-less calls no longer produce a reference
    // read at all (the old "buggy" no-offset read of 12 cannot happen).
    const summaryAnchorless = computeSummary(series);
    expect(summaryAnchorless.reference_cumulative).toBeUndefined();
  });
});

describe("mapLtsResponseToCumulativeSeries (migrated from legacy single-period mapper, 911/TD-7)", () => {
  it("maps LTS response to cumulative points", () => {
    // Implementation treats sum as running total: first sum is reference, deltas become points.
    // Sums 2, 4, 9 → deltas 2, 5 → cumulative 2, 7.
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.energy": [
          { start: "2024-01-01T00:00:00+00:00", sum: 2, unit_of_measurement: "kWh" },
          { start: "2024-01-02T00:00:00+00:00", sum: 4, unit_of_measurement: "kWh" },
          { start: "2024-01-03T00:00:00+00:00", sum: 9, unit_of_measurement: "kWh" }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.energy", "Current period");

    expect(cum).toBeDefined();
    expect(cum!.unit).toBe("kWh");
    expect(cum!.points).toHaveLength(2);
    expect(cum!.points[0]!.value).toBe(2);
    expect(cum!.points[1]!.value).toBe(7);
    const tJan1 = new Date("2024-01-01T00:00:00Z").getTime();
    const tJan2 = new Date("2024-01-02T00:00:00Z").getTime();
    expect(cum!.points[0]!.timestamp).toBe(tJan1);
    expect(cum!.points[1]!.timestamp).toBe(tJan2);
  });

  it("places sum-delta timestamps on period start so first day matches daily axis slot 0", () => {
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.e": [
          { start: "2026-04-01T00:00:00+00:00", sum: 1000, unit_of_measurement: "kWh" },
          { start: "2026-04-02T00:00:00+00:00", sum: 1005, unit_of_measurement: "kWh" }
        ]
      }
    };
    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.e", "Current");
    expect(cum).toBeDefined();
    const timeline = buildTimelineSlots(
      new Date("2026-04-01T00:00:00Z"),
      new Date("2026-04-15T15:00:00Z"),
      "day",
      "UTC"
    );
    expect(timeline.length).toBeGreaterThan(0);
    expect(cum!.points[0]!.timestamp).toBe(timeline[0]!);
  });

  it("derives per-bucket delta from max - min when only mean/min/max are returned (issue #45)", () => {
    // Real-world response shape for a template sensor that sums cumulative sources but was
    // not declared as `state_class: total_increasing`. HA's recorder keeps it as
    // measurement-class, so only mean/min/max are stored. The readings are monotonically
    // increasing (cumulative meter), and each bucket's `min` equals the previous `max`, so
    // `max - min` is the period delta.
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.energy_sum": [
          { start: 1774994400000, mean: 4018.44, min: 4012.5, max: 4025.85 } as any,
          { start: 1775080800000, mean: 4031.9, min: 4025.85, max: 4039.05 } as any,
          { start: 1775167200000, mean: 4047.53, min: 4039.05, max: 4062.77 } as any
        ]
      }
    };
    const cum = mapLtsResponseToCumulativeSeries(
      response,
      "sensor.energy_sum",
      "Current"
    );
    expect(cum).toBeDefined();
    expect(cum!.points).toHaveLength(3);
    expect(cum!.points[0]!.rawValue).toBeCloseTo(13.35, 2);
    expect(cum!.points[1]!.rawValue).toBeCloseTo(13.2, 2);
    expect(cum!.points[2]!.rawValue).toBeCloseTo(23.72, 2);
    expect(cum!.points[0]!.value).toBeCloseTo(13.35, 2);
    expect(cum!.points[1]!.value).toBeCloseTo(26.55, 2);
    expect(cum!.points[2]!.value).toBeCloseTo(50.27, 2);
    expect(cum!.points[0]!.timestamp).toBe(1774994400000);
  });

  it("skips measurement buckets where max < min (non-cumulative sensor)", () => {
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.weird": [
          { start: 1000, mean: 10, min: 10, max: 5 } as any,
          { start: 2000, mean: 20, min: 5, max: 25 } as any
        ]
      }
    };
    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.weird", "Current");
    expect(cum).toBeDefined();
    expect(cum!.points).toHaveLength(1);
    expect(cum!.points[0]!.rawValue).toBe(20);
  });

  it("produces empty series when units are inconsistent", () => {
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.energy": [
          { start: "2024-01-01T00:00:00+00:00", sum: 2, unit_of_measurement: "kWh" },
          { start: "2024-01-02T00:00:00+00:00", sum: 3, unit_of_measurement: "Wh" }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.energy", "Current period");

    // First point (sum) is consumed as baseline; second unit mismatch yields no further points
    expect(cum).toBeDefined();
    expect(cum!.points.length).toBeLessThanOrEqual(1);
    expect(cum!.unit).toBeDefined();
  });
});

describe("normalizePoints — change-first (issue #56 new month problem)", () => {
  it("prefers `change` over `sum`: first bucket kept, own-start timestamps, zero bucket preserved", () => {
    // HA returns BOTH `sum` and `change` for total/total_increasing. With change-first,
    // the first bucket is a real point (not a baseline), each value is stamped with its
    // own bucket start, and the zero-consumption bucket is preserved as an explicit 0.
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.gas": [
          { start: "2026-07-01T00:00:00+00:00", sum: 100, change: 5, unit_of_measurement: "m³" },
          { start: "2026-07-02T00:00:00+00:00", sum: 105, change: 3, unit_of_measurement: "m³" },
          { start: "2026-07-03T00:00:00+00:00", sum: 108, change: 0, unit_of_measurement: "m³" }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.gas", "Current");
    expect(cum).toBeDefined();
    expect(cum!.points).toHaveLength(3);

    const tJul1 = new Date("2026-07-01T00:00:00Z").getTime();
    const tJul2 = new Date("2026-07-02T00:00:00Z").getTime();
    const tJul3 = new Date("2026-07-03T00:00:00Z").getTime();

    // First bucket included (5), not consumed as a baseline.
    expect(cum!.points[0]!.rawValue).toBe(5);
    expect(cum!.points[0]!.value).toBe(5);
    expect(cum!.points[0]!.timestamp).toBe(tJul1);

    // Second bucket: cumulative 5 + 3 = 8, stamped on its own start (no one-bucket shift).
    expect(cum!.points[1]!.rawValue).toBe(3);
    expect(cum!.points[1]!.value).toBe(8);
    expect(cum!.points[1]!.timestamp).toBe(tJul2);

    // Zero-consumption bucket preserved as an explicit 0 point.
    expect(cum!.points[2]!.rawValue).toBe(0);
    expect(cum!.points[2]!.value).toBe(8);
    expect(cum!.points[2]!.timestamp).toBe(tJul3);
  });

  it("skips negative `change` (meter reset) but keeps zero", () => {
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.gas": [
          { start: "2026-07-01T00:00:00+00:00", sum: 100, change: -5, unit_of_measurement: "m³" },
          { start: "2026-07-02T00:00:00+00:00", sum: 95, change: 2, unit_of_measurement: "m³" },
          { start: "2026-07-03T00:00:00+00:00", sum: 97, change: 0, unit_of_measurement: "m³" }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.gas", "Current");
    expect(cum).toBeDefined();
    // Negative bucket dropped; the 2 and the 0 are kept.
    expect(cum!.points).toHaveLength(2);
    expect(cum!.points[0]!.rawValue).toBe(2);
    expect(cum!.points[1]!.rawValue).toBe(0);
  });

  it("falls back to `sum` differencing when `change` is absent (older HA)", () => {
    // No `change` field → the legacy running-total differencing path still applies:
    // first sum is the baseline (skipped), subsequent sums become deltas.
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.energy": [
          { start: "2024-01-01T00:00:00+00:00", sum: 100, unit_of_measurement: "kWh" },
          { start: "2024-01-02T00:00:00+00:00", sum: 105, unit_of_measurement: "kWh" },
          { start: "2024-01-03T00:00:00+00:00", sum: 113, unit_of_measurement: "kWh" }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.energy", "Current");
    expect(cum).toBeDefined();
    expect(cum!.points).toHaveLength(2);
    expect(cum!.points[0]!.rawValue).toBe(5);
    expect(cum!.points[1]!.rawValue).toBe(8);
  });

  // Issue #87 (d)/D5 deliberate re-pin (T-017): the #56 "new month problem"
  // guarantee survives the anchor — zero buckets are preserved through the
  // fill (rawValue 0, held cumulative), and the containment read finds the
  // reference at the comparison moment (slot 2 → 2025-07-03 → 30). Anchor-less
  // calls return undefined by design (the ≤-match read is retired).
  it("fresh period (all-zero current) yields 0 / -100% in computeSummary, not undefined", () => {
    // The "new month problem": at the start of a new period the current series is all
    // zeros. With zero buckets preserved, computeSummary must produce a real comparison
    // (0 so far, -100% vs reference) instead of `reference_cumulative = undefined`.
    const T_CUR = Date.UTC(2026, 6, 1); // Jul 1 2026
    const T_REF = Date.UTC(2025, 6, 1); // Jul 1 2025

    // Current: 3 daily buckets, all zero consumption so far.
    const curTs = [T_CUR, T_CUR + DAY_MS, T_CUR + 2 * DAY_MS];
    const current = makeCumulativeFromTimestampsRaws(curTs, [0, 0, 0]);

    // Reference: 3 daily buckets, 10 each → cumulative 10, 20, 30.
    const refTs = [T_REF, T_REF + DAY_MS, T_REF + 2 * DAY_MS];
    const reference = makeCumulativeFromTimestampsRaws(refTs, [10, 10, 10]);

    const series = comparisonFrom(current, reference);
    const summary = computeSummary(series, undefined, {
      timeline: curTs,
      comparisonMomentMs: curTs[2]!,
      referenceAlignStartMs: T_REF
    });

    expect(summary.current_cumulative).toBe(0);
    expect(summary.reference_cumulative).toBe(30);
    expect(summary.difference).toBe(-30);
    expect(summary.differencePercent).toBeCloseTo(-100, 5);
  });
});

describe("normalizePoints — zeroIncrement provenance (refine zero-increment-as-gap)", () => {
  it("stamps zeroIncrement: true on change-first rows whose emitted raw value is 0", () => {
    // Owner case (heat-pump outage, Dec 2026): LTS returns real `change: 0` rows
    // while the device is unplugged. The renderer must be able to tell these real
    // zero-increment buckets apart from filled/null buckets — an independent
    // provenance flag, never borrowed from `filled`.
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.hp_total_meter": [
          { start: "2026-05-22T00:00:00+00:00", sum: 4260010, change: 7, unit_of_measurement: "kWh" },
          { start: "2026-05-23T00:00:00+00:00", sum: 4260010, change: 0, unit_of_measurement: "kWh" },
          { start: "2026-05-24T00:00:00+00:00", sum: 4260010, change: 0, unit_of_measurement: "kWh" },
          { start: "2026-10-15T00:00:00+00:00", sum: 4260020, change: 10, unit_of_measurement: "kWh" }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.hp_total_meter", "Current");
    expect(cum).toBeDefined();
    expect(cum!.points).toHaveLength(4);

    // Positive increment: flag absent (not `false` — absent keeps the point
    // surface clean for the renderer hash and JSON comparisons).
    expect(cum!.points[0]!.zeroIncrement).toBeUndefined();

    // Zero increment (the outage rows): flag true, emitted value untouched.
    expect(cum!.points[1]!.rawValue).toBe(0);
    expect(cum!.points[1]!.zeroIncrement).toBe(true);
    expect(cum!.points[2]!.zeroIncrement).toBe(true);

    // The flag rides through the cumulative mapping (toCumulativeSeries spreads
    // the point), and the cumulative value still advances on the resumption row.
    expect(cum!.points[3]!.zeroIncrement).toBeUndefined();
    expect(cum!.points[3]!.value).toBe(17); // 7 + 0 + 0 + 10
  });

  it("does not stamp the flag on the sum-differencing fallback (deltas are always > 0)", () => {
    // The legacy sum path skips `delta <= 0`, so it can never emit a zero point —
    // the flag must stay absent there (pin: stamping lives on the rawValue === 0
    // emission rule, not on a specific statistics field).
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.energy": [
          { start: "2024-01-01T00:00:00+00:00", sum: 100, unit_of_measurement: "kWh" },
          { start: "2024-01-02T00:00:00+00:00", sum: 105, unit_of_measurement: "kWh" },
          { start: "2024-01-03T00:00:00+00:00", sum: 113, unit_of_measurement: "kWh" }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.energy", "Current");
    expect(cum).toBeDefined();
    expect(cum!.points).toHaveLength(2);
    expect(cum!.points.every((p) => p.zeroIncrement === undefined)).toBe(true);
  });

  it("stamps the flag on measurement-class rows whose max - min is 0", () => {
    // The emission rule is `rawValue === 0`, field-agnostic: a measurement-class
    // bucket with max === min emits 0 and must carry the flag too.
    const response: LtsStatisticsResponse = {
      results: {
        "sensor.power_sum": [
          { start: 1000, min: 42, max: 42 },
          { start: 2000, min: 42, max: 50 }
        ]
      }
    };

    const cum = mapLtsResponseToCumulativeSeries(response, "sensor.power_sum", "Current");
    expect(cum).toBeDefined();
    expect(cum!.points).toHaveLength(2);
    expect(cum!.points[0]!.rawValue).toBe(0);
    expect(cum!.points[0]!.zeroIncrement).toBe(true);
    expect(cum!.points[1]!.zeroIncrement).toBeUndefined();
  });
});

describe("computeTextSummary", () => {
  it("reports higher usage correctly", () => {
    const summary = {
      current_cumulative: 20,
      reference_cumulative: 10,
      difference: 10,
      differencePercent: 100,
      unit: "kWh"
    };

    const text = computeTextSummary(summary);

    expect(text.trend).toBe("higher");
    expect(text.diffValue).toBeCloseTo(10);
    expect(text.unit).toBe("kWh");
  });

  it("reports lower usage correctly for negative difference", () => {
    const summary = {
      current_cumulative: 5,
      reference_cumulative: 10,
      difference: -5,
      differencePercent: -50,
      unit: "kWh"
    };

    const text = computeTextSummary(summary);

    expect(text.trend).toBe("lower");
    expect(text.diffValue).toBeCloseTo(5);
    expect(text.unit).toBe("kWh");
  });

  it("reports similar usage when difference is very small", () => {
    const summary = {
      current_cumulative: 10.004,
      reference_cumulative: 10,
      difference: 0.004,
      differencePercent: 0.04,
      unit: "kWh"
    };

    const text = computeTextSummary(summary);

    expect(text.trend).toBe("similar");
    expect(text.diffValue).toBeCloseTo(0.004);
    expect(text.unit).toBe("kWh");
  });

  it("propagates unit without depending on locale", () => {
    const summary = {
      current_cumulative: 100,
      reference_cumulative: 80,
      difference: 20,
      differencePercent: 25,
      unit: "m³"
    };

    const text = computeTextSummary(summary);

    expect(text.trend).toBe("higher");
    expect(text.unit).toBe("m³");
  });

  it("reports lower usage correctly", () => {
    const summary = {
      current_cumulative: 5,
      reference_cumulative: 10,
      difference: -5,
      differencePercent: -50,
      unit: "kWh"
    };

    const text = computeTextSummary(summary);

    expect(text.trend).toBe("lower");
    expect(text.diffValue).toBeCloseTo(5);
    expect(text.unit).toBe("kWh");
  });

  it("handles missing reference data", () => {
    const summary = {
      current_cumulative: 5,
      reference_cumulative: undefined,
      difference: undefined,
      differencePercent: undefined,
      unit: "kWh"
    };

    const text = computeTextSummary(summary as any);

    expect(text.trend).toBe("unknown");
    expect(text.diffValue).toBeUndefined();
    expect(text.unit).toBe("kWh");
  });
});

describe("formatSigned", () => {
  const formatter = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  });

  it("formats positive value with + prefix", () => {
    const result = formatSigned(12.5, formatter, "kWh");
    expect(result).toBe("+12.5 kWh");
  });

  it("formats negative value with − (U+2212) prefix and absolute value", () => {
    const result = formatSigned(-12.5, formatter, "kWh");
    expect(result).toBe("\u221212.5 kWh");
  });

  it("formats zero with no sign prefix", () => {
    const result = formatSigned(0, formatter, "kWh");
    expect(result).toBe("0.0 kWh");
  });

  it("appends unit string correctly", () => {
    const result = formatSigned(5.3, formatter, "%");
    expect(result).toBe("+5.3 %");
  });

  it("respects formatter precision for negative values", () => {
    const precisionFormatter = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    const result = formatSigned(-99.999, precisionFormatter, "Wh");
    expect(result).toMatch(/\u2212100\.\d{2} Wh/);
  });
});

/** Noon UTC on calendar date — stable across CI host zones. */
const utcNoon = (y: number, m: number, d: number): Date =>
  new Date(Date.UTC(y, m - 1, d, 12, 0, 0, 0));

describe("buildChartTimeline (006 FR-C / FR-D / FR-H)", () => {
  it("uses IANA time zone for day buckets, not implicit local drift", () => {
    const rangeStart = new Date(Date.UTC(2025, 5, 15, 6, 0, 0, 0));
    const rangeEnd = new Date(Date.UTC(2025, 5, 18, 6, 0, 0, 0));
    const windows: ResolvedWindow[] = [
      {
        index: 0,
        id: "current",
        role: "current",
        start: rangeStart,
        end: rangeEnd,
        aggregation: "day"
      }
    ];
    const utc = buildChartTimeline(windows, "UTC");
    const warsaw = buildChartTimeline(windows, "Europe/Warsaw");
    expect(utc.timeline[0]).not.toBe(warsaw.timeline[0]);
  });

  it("uses IANA time zone for month buckets, not implicit local drift (issue #79)", () => {
    // Suite runs TZ=UTC: pre-fix native Date math gave the UTC month start
    // (2025-06-01T00:00Z) regardless of `timeZone`; the Warsaw month start
    // is 2025-05-31T22:00Z.
    const rangeStart = new Date(Date.UTC(2025, 5, 15, 6, 0, 0, 0));
    const rangeEnd = new Date(Date.UTC(2025, 5, 18, 6, 0, 0, 0));
    const slots = buildTimelineSlots(
      rangeStart,
      rangeEnd,
      "month",
      "Europe/Warsaw"
    );
    const expected = [
      DateTime.fromObject(
        { year: 2025, month: 6, day: 1 },
        { zone: "Europe/Warsaw" }
      ).toMillis()
    ];
    expect(slots).toEqual(expected);
  });

  it("advances month buckets in the IANA time zone, not the browser zone (issue #79)", () => {
    // Pre-fix native setMonth kept the browser-local day number: Feb 1 Warsaw
    // (Jan 31 23:00Z) rolled over to Mar 3 (Feb 31 overflow) instead of
    // Mar 1 Warsaw (Feb 28 23:00Z).
    const zone = "Europe/Warsaw";
    for (let m = 1; m <= 12; m++) {
      const start = DateTime.fromObject(
        { year: 2026, month: m, day: 1 },
        { zone }
      );
      const expected = DateTime.fromObject(
        { year: m === 12 ? 2027 : 2026, month: m === 12 ? 1 : m + 1, day: 1 },
        { zone }
      ).toMillis();
      expect(advanceSlotStartMs(start.toMillis(), "month", zone)).toBe(
        expected
      );
    }
  });

  it("N=2 unequal calendar months (day): axis = max slots, forecast from window 0 (golden G5)", () => {
    const windows: ResolvedWindow[] = [
      {
        index: 0,
        id: "current",
        role: "current",
        start: utcNoon(2024, 2, 1),
        end: utcNoon(2024, 2, 29),
        aggregation: "day"
      },
      {
        index: 1,
        id: "reference",
        role: "reference",
        start: utcNoon(2024, 3, 1),
        end: utcNoon(2024, 3, 31),
        aggregation: "day"
      }
    ];
    const { timeline, forecastPeriodBuckets } = buildChartTimeline(
      windows,
      "UTC"
    );
    expect(timeline.length).toBe(31);
    expect(forecastPeriodBuckets).toBe(29);
    expect(countBucketsForWindow(windows[0]!, "UTC")).toBe(29);
    // FR-B: prefix = current (Feb) calendar; tail = ordinal day steps into Mar
    expect(timeline.length).toBe(31);
    const feb1 = DateTime.fromMillis(timeline[0]!, { zone: "UTC" }).startOf("day");
    expect(feb1.month).toBe(2);
    expect(feb1.day).toBe(1);
    const lastFeb = DateTime.fromMillis(timeline[28]!, { zone: "UTC" }).startOf("day");
    expect(lastFeb.month).toBe(2);
    expect(lastFeb.day).toBe(29);
    const mar1 = DateTime.fromMillis(timeline[29]!, { zone: "UTC" }).startOf("day");
    expect(mar1.month).toBe(3);
    expect(mar1.day).toBe(1);
    const mar2 = DateTime.fromMillis(timeline[30]!, { zone: "UTC" }).startOf("day");
    expect(mar2.month).toBe(3);
    expect(mar2.day).toBe(2);

    const idxMidFeb = findNowSlotIndexOnComparisonAxis(
      timeline,
      windows[0]!.start.getTime(),
      windows[0]!.end.getTime(),
      "day",
      "UTC",
      Date.UTC(2024, 1, 15, 12, 0, 0)
    );
    expect(idxMidFeb).toBe(14);

    const idxAfterFeb = findNowSlotIndexOnComparisonAxis(
      timeline,
      windows[0]!.start.getTime(),
      windows[0]!.end.getTime(),
      "day",
      "UTC",
      Date.UTC(2024, 2, 20, 12, 0, 0)
    );
    expect(idxAfterFeb).toBe(28);
  });

  it("N≥3: timeline length = max nominal slots at window 0 aggregation", () => {
    const windows: ResolvedWindow[] = [
      {
        index: 0,
        id: "current",
        role: "current",
        start: utcNoon(2025, 1, 1),
        end: utcNoon(2025, 1, 31),
        aggregation: "day"
      },
      {
        index: 1,
        id: "reference",
        role: "reference",
        start: utcNoon(2024, 1, 1),
        end: utcNoon(2024, 4, 30),
        aggregation: "day"
      },
      {
        index: 2,
        id: "context",
        role: "context",
        start: utcNoon(2023, 1, 1),
        end: utcNoon(2023, 2, 28),
        aggregation: "day"
      }
    ];
    const counts = windows.map((w) =>
      countBucketsForWindow(w, "UTC")
    );
    const maxSlots = Math.max(...counts);
    const { timeline, forecastPeriodBuckets } = buildChartTimeline(
      windows,
      "UTC"
    );
    expect(timeline.length).toBe(maxSlots);
    expect(forecastPeriodBuckets).toBe(counts[0]);
  });
});

describe("carryForwardCurrentCumulativeAtNow (FR-G)", () => {
  it("fills the slot containing now when LTS left it null", () => {
    const t0 = Date.UTC(2025, 0, 1);
    const timeline = [t0, t0 + DAY_MS, t0 + 2 * DAY_MS];
    const aligned: (number | null)[] = [10, 20, null];
    const nowMs = t0 + 2 * DAY_MS + 3600000;
    carryForwardCurrentCumulativeAtNow(
      aligned,
      timeline,
      nowMs,
      t0,
      t0,
      t0 + 10 * DAY_MS,
      "day",
      "UTC"
    );
    expect(aligned[2]).toBe(20);
  });
});

