/**
 * Issue #87 (delta-line-glitch) — ground-truth regression on the REAL reported
 * payload.
 *
 * Provenance: the issue report's Card.Config.md "## API responses" section,
 * extracted verbatim to `issue-87-api-responses.json` (owner decision
 * 2026-12-15: the reported data is not private and may back regular tests;
 * the env-gated verbatim repro in `.specify/bugs/delta-line-glitch/` was
 * converted into this current-version test and removed). Companion to the
 * synthetic mechanism regression `delta-line-glitch-87.test.ts` (distilled
 * fixture): this file pins the post-(d) behavior on the EXACT case that
 * triggered the bug — the panel reference reads the same today-slot
 * containment as the chart's reference dot, with the real numbers.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { mapLtsResponseToCumulativeSeries } from "../../src/card/ha-api";
import {
  assembleComparisonSeries,
  buildReadyState,
  type ChartTimeline
} from "../../src/card/pipeline/ready-state-builder";
import {
  buildChartTimeline,
  findNowSlotIndexOnComparisonAxis,
  referenceCumulativeAtComparisonMoment
} from "../../src/card/timeline";
import type { LtsStatisticPoint, ResolvedWindow } from "../../src/card/types";
import type { LocalizeFunction, ResolvedLocale } from "../../src/card/localize";

const ENTITY = "sensor.kuchenka_mss310_energy";
const TZ = "Europe/Warsaw"; // window starts at 23:00Z == Monday 00:00 local

/**
 * The issue's resolved windows (Card.Config.md "Time Windows", as pinned by
 * the assessment repro). Window 0: 2025-12-31T23:00Z → 2026-12-12T15:44:24Z
 * (50 weekly slots); window 1 starts exactly 52 weeks earlier.
 */
const WINDOWS: ResolvedWindow[] = [
  {
    index: 0,
    id: "current",
    role: "current",
    start: new Date("2025-12-31T23:00:00.000Z"),
    end: new Date("2026-12-12T15:44:24.313Z"),
    aggregation: "week"
  },
  {
    index: 1,
    id: "reference",
    role: "reference",
    start: new Date("2024-12-31T23:00:00.000Z"),
    end: new Date("2025-12-31T22:59:59.999Z"),
    aggregation: "week"
  }
];

/**
 * "now" inferred from the issue screenshot's bold "10 Dec" today tick (the
 * issue's window ends 2026-12-12T15:44Z). Any `now` inside the weekly bucket
 * 2026-12-09T23:00Z → 2026-12-16T23:00Z yields the same today slot (49), so
 * the inferred day does not affect the pinned numbers.
 */
const NOW = new Date("2026-12-10T12:00:00.000Z");
const TODAY_SLOT = 49;

const RESOLVED: ResolvedLocale = {
  language: "en",
  numberFormat: "language",
  timeZone: "UTC"
};

// The numeric pipeline is language-neutral; the stub keeps the FR-002
// signature honest without pulling the translation dictionaries in.
const localize: LocalizeFunction = (key) => key;

function loadPayload(): Record<string, LtsStatisticPoint[]>[] {
  const here = dirname(fileURLToPath(import.meta.url));
  return JSON.parse(
    readFileSync(join(here, "issue-87-api-responses.json"), "utf8")
  ) as Record<string, LtsStatisticPoint[]>[];
}

function buildFixture() {
  const payload = loadPayload();
  expect(payload).toHaveLength(2);
  const current = mapLtsResponseToCumulativeSeries(
    { results: { [ENTITY]: payload[0]![ENTITY]! } },
    ENTITY,
    "2026"
  );
  const reference = mapLtsResponseToCumulativeSeries(
    { results: { [ENTITY]: payload[1]![ENTITY]! } },
    ENTITY,
    "2025"
  );
  expect(current, "current series maps").toBeDefined();
  expect(reference, "reference series maps").toBeDefined();

  const chartTime: ChartTimeline = buildChartTimeline(WINDOWS, TZ);
  const series = assembleComparisonSeries(
    [current!, reference!],
    WINDOWS,
    "week",
    TZ,
    "Wh"
  );
  const state = buildReadyState(
    series,
    WINDOWS,
    {},
    chartTime,
    RESOLVED,
    localize,
    { rawUnit: "Wh", now: NOW }
  );
  if (state.status !== "ready") {
    throw new Error(`expected a ready state, got "${state.status}"`);
  }
  return { chartTime, state, rawCurrent: current! };
}

describe("issue #87 — real-payload ground-truth regression (solution d)", () => {
  it("the reported case's data conditions hold: reset row skipped, series ends before the today slot", () => {
    const { chartTime, rawCurrent } = buildFixture();

    // The reset row (change = −234078, the last current-feed row) is skipped
    // by normalization → the RAW current series ends BEFORE the today slot:
    // the #87 data condition that made the ≤-match panel anchor drift early.
    // (The post-(d) filled series in `state` extends to the moment — that is
    // the fix; the condition lives in the raw data.)
    const todaySlotIndex = findNowSlotIndexOnComparisonAxis(
      chartTime.timeline,
      WINDOWS[0]!.start.getTime(),
      WINDOWS[0]!.end.getTime(),
      "week",
      TZ,
      NOW.getTime()
    );
    expect(todaySlotIndex).toBe(TODAY_SLOT);

    const points = rawCurrent.points;
    const lastTs = points[points.length - 1]!.timestamp;
    expect(lastTs < chartTime.timeline[TODAY_SLOT]!).toBe(true);
  });

  it("panel == dot: the panel reference reads the SAME today slot as the chart dot", () => {
    const { chartTime, state } = buildFixture();

    // The (d) seam on the real data: the panel's reference anchor is the
    // today-slot containment read — the same helper the renderer's dot uses.
    const dotRead = referenceCumulativeAtComparisonMoment(
      state.comparisonSeries.reference!.points,
      chartTime.timeline,
      NOW.getTime(), // < endOfWindow0 → comparisonMoment = now
      chartTime.alignStartsMs[1]!
    );
    expect(dotRead).toBeDefined();
    expect(state.summary.reference_cumulative).toBe(dotRead);
  });

  it("pins the real post-(d) numbers recorded by the changelog migration note", () => {
    const { state } = buildFixture();
    const { current_cumulative, reference_cumulative, difference, differencePercent } =
      state.summary;

    // Hand-derived from the changelog migration note (issue #87, [Unreleased]
    // Fixed): the pre-(d) panel read 137.784 with delta +24.351 (+17.67 %);
    // the note records the transition to the today-slot reference and the
    // sign flip to −13.191 (−7.5 %).
    //   current_cumulative = 137.784 + 24.351 = 162.135 kWh
    //   reference_cumulative = current_cumulative − difference
    //                       = 162.135 − (−13.191) = 175.326 kWh
    // Unit: rawUnit "Wh" auto-prefixed to kWh by the scaling step.
    expect(current_cumulative).toBeCloseTo(162.135, 3);
    expect(reference_cumulative).toBeCloseTo(175.326, 3);
    expect(difference).toBeCloseTo(-13.191, 3);
    expect(differencePercent).toBeCloseTo(-7.5, 1);
  });
});
