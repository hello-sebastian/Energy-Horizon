import { describe, it, expect } from "vitest";
import { fillGapsCarryForward } from "../../src/card/pipeline/gap-fill";
import type { TimeSeriesPoint } from "../../src/card/types";

/**
 * Issue #87 — data-layer carry-forward fill (brief §4.2, §9 invariants 2/3/4/7):
 * empty LTS buckets inside the fill range — from the first real point through
 * the OPEN bucket containing `comparisonMoment` — receive flat carry-forward
 * points (`rawValue: 0`, cumulative held, `filled: true` provenance). Leading
 * gaps stay empty (no invented first value); the fill never extends past
 * `comparisonMoment`, window 0's nominal end (900/spec.md:240) or `timeline[]`.
 *
 * The module under test (`src/card/pipeline/gap-fill.ts`) is pure ms arithmetic
 * over the slot grid; slot membership uses the chart's half-open containment
 * rule ([slotStart, slotNextStart)), so bucket-start-stamped points (issue #56)
 * and off-grid points map to the same slot.
 *
 * Synthetic fixtures only (Section 1 privacy rule): 2026-01-01 UTC, daily grid.
 */

const DAY_MS = 86400000;
const HOUR_MS = 3600000;

const day0 = Date.UTC(2026, 0, 1);
const timeline = Array.from({ length: 10 }, (_, i) => day0 + i * DAY_MS);
// Window 0's nominal end per `resolveGeneric`: start + duration − 1ms — the
// window's last millisecond. A slot is inside window 0 iff ts <= window0EndMs.
const window0EndMs = day0 + 10 * DAY_MS - 1;

/** Real (non-filled) points stamped at bucket starts; cumulative = running sum. */
function pointsAt(
  entries: Array<[slot: number, increment: number]>
): TimeSeriesPoint[] {
  let cumulative = 0;
  return entries.map(([slot, inc]) => {
    cumulative += inc;
    return { timestamp: timeline[slot]!, value: cumulative, rawValue: inc };
  });
}

function fill(points: TimeSeriesPoint[], comparisonMoment: number) {
  return fillGapsCarryForward(points, timeline, comparisonMoment, window0EndMs);
}

describe("fillGapsCarryForward (issue #87)", () => {
  it("fills the trailing region up to the open bucket, flat with provenance", () => {
    const input = pointsAt([
      [0, 10],
      [1, 15]
    ]);
    const inputCopy = input.map((p) => ({ ...p }));

    // Mid-day on slot 6 → the open bucket is slot 6; the fill includes it
    // (FR-901-B endpoint note: the −1 in completedBuckets assumes the last
    // point is the open bucket).
    const output = fill(input, timeline[6]! + 14 * HOUR_MS);

    // Trailing slots 2–6 filled; slots 7–9 (past comparisonMoment) stay absent.
    expect(output.map((p) => p.timestamp)).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((i) => timeline[i])
    );
    // Real points pass through unchanged — no provenance flag on them.
    expect(output[0]).toEqual(input[0]);
    expect(output[1]).toEqual(input[1]);
    expect(output[0]!.filled).toBeUndefined();
    // Filled buckets: cumulative held flat at the last real value (25), zero
    // consumption, provenance set (invariant 3). Never interpolated.
    for (const p of output.slice(2)) {
      expect(p.value).toBe(25);
      expect(p.rawValue).toBe(0);
      expect(p.filled).toBe(true);
    }
    // Purity: the input series is not mutated.
    expect(input).toEqual(inputCopy);
  });

  it("fills interior holes flat at the preceding cumulative — never interpolated", () => {
    // Real at slots 0,1 (cumulative 10, 25) and 4,5 (cumulative 30, 35);
    // interior hole at slots 2–3, trailing region from slot 6.
    const input = pointsAt([
      [0, 10],
      [1, 15],
      [4, 5],
      [5, 5]
    ]);

    const output = fill(input, timeline[6]! + 12 * HOUR_MS);

    const bySlot = new Map(output.map((p) => [p.timestamp, p]));
    // Interior holes hold the last real cumulative BEFORE them (25) — not a
    // linear interpolation toward 30 (invariant 2: "never interpolated").
    expect(bySlot.get(timeline[2]!)!.value).toBe(25);
    expect(bySlot.get(timeline[2]!)!.filled).toBe(true);
    expect(bySlot.get(timeline[2]!)!.rawValue).toBe(0);
    expect(bySlot.get(timeline[3]!)!.value).toBe(25);
    expect(bySlot.get(timeline[3]!)!.filled).toBe(true);
    // The trailing fill after the last real point holds its value (35).
    expect(bySlot.get(timeline[6]!)!.value).toBe(35);
    expect(bySlot.get(timeline[6]!)!.filled).toBe(true);
    // Real points untouched.
    expect(bySlot.get(timeline[4]!)!.value).toBe(30);
    expect(bySlot.get(timeline[4]!)!.filled).toBeUndefined();
    expect(output).toHaveLength(7); // slots 0–6
  });

  it("treats a reset week as a no-data bucket: filled flat, no re-anchoring", () => {
    // A negative-`change` row is skipped upstream by normalizePoints, so the
    // reset week (slot 3) is simply absent from the input — a hole inside the
    // fill range, not a real point (brief §4.2, invariant 7).
    const input = pointsAt([
      [0, 10],
      [1, 15],
      [2, 10],
      [4, 5],
      [5, 5]
    ]);

    const output = fill(input, timeline[7]! + 12 * HOUR_MS);

    const bySlot = new Map(output.map((p) => [p.timestamp, p]));
    const resetSlot = bySlot.get(timeline[3]!)!;
    // The reset week receives the flat carry-forward value (35 — the last real
    // cumulative before it); the cumulative never drops (no re-anchoring,
    // correct for the YTD sum).
    expect(resetSlot.value).toBe(35);
    expect(resetSlot.rawValue).toBe(0);
    expect(resetSlot.filled).toBe(true);
    // The fill continues past the reset week to the open bucket (slot 7).
    expect(bySlot.get(timeline[6]!)!.value).toBe(45);
    expect(bySlot.get(timeline[6]!)!.filled).toBe(true);
    expect(bySlot.get(timeline[7]!)!.value).toBe(45);
    expect(bySlot.get(timeline[7]!)!.filled).toBe(true);
    expect(output).toHaveLength(8); // slots 0–7
  });

  it("never invents the first value: leading gaps stay empty", () => {
    // First real point at slot 3; slots 0–2 are a leading gap.
    const input = pointsAt([
      [3, 10],
      [4, 15]
    ]);

    const output = fill(input, timeline[6]! + 12 * HOUR_MS);

    // Output starts at the first real point — no point before it, filled or
    // not (invariant 4). The trailing fill runs from the first real point on.
    expect(output[0]!.timestamp).toBe(timeline[3]);
    expect(output.some((p) => p.timestamp < timeline[3]!)).toBe(false);
    expect(output).toHaveLength(4); // slots 3–6
    expect(output[2]!.filled).toBe(true);
    expect(output[3]!.value).toBe(25);
  });

  it("leaves the no-data state untouched: empty input stays empty", () => {
    expect(fill([], timeline[5]! + 12 * HOUR_MS)).toEqual([]);
  });

  it("returns the input unchanged when comparisonMoment precedes the first real point", () => {
    const input = pointsAt([
      [3, 10],
      [4, 15]
    ]);
    expect(fill(input, timeline[1]! + 12 * HOUR_MS)).toEqual(input);
  });

  it("returns the input unchanged when the timeline is empty", () => {
    const input = pointsAt([[3, 10]]);
    const output = fillGapsCarryForward(input, [], timeline[1]!, window0EndMs);
    expect(output).toEqual(input);
  });

  it("never fills past comparisonMoment: later slots stay absent", () => {
    const input = pointsAt([
      [0, 10],
      [1, 15]
    ]);
    // Mid-day on slot 4 → the fill stops at slot 4 even though the timeline
    // runs to slot 9.
    const output = fill(input, timeline[4]! + 12 * HOUR_MS);
    expect(output.map((p) => p.timestamp)).toEqual(
      [0, 1, 2, 3, 4].map((i) => timeline[i])
    );
  });

  it("never fills past window 0's nominal end (900 edge case 7)", () => {
    // Ordinal tail: on multi-window charts the axis extends past window 0
    // (buildFullTimelineForWindows). Production clamps comparisonMoment to
    // min(now, endOfWindow0) (T-013); this pins the module's own guard for an
    // unclamped moment.
    const longTimeline = Array.from({ length: 12 }, (_, i) => day0 + i * DAY_MS);
    const input: TimeSeriesPoint[] = [
      { timestamp: longTimeline[0]!, value: 10, rawValue: 10 },
      { timestamp: longTimeline[1]!, value: 25, rawValue: 15 }
    ];
    const comparisonMoment = day0 + 11.5 * DAY_MS; // unclamped, past window 0

    const output = fillGapsCarryForward(
      input,
      longTimeline,
      comparisonMoment,
      window0EndMs
    );

    // The fill stops at slot 9 — the last slot inside window 0 (ts <= end);
    // tail slots 10–11 stay empty.
    expect(output[output.length - 1]!.timestamp).toBe(longTimeline[9]!);
    expect(output.some((p) => p.timestamp > window0EndMs)).toBe(false);
  });

  it("never emits timestamps outside timeline[]", () => {
    const input = pointsAt([
      [0, 10],
      [1, 15]
    ]);
    // Comparison moment far past the whole timeline: the fill stops at the
    // last timeline slot — no phantom daily points beyond it.
    const output = fill(input, day0 + 30 * DAY_MS);
    expect(output.map((p) => p.timestamp)).toEqual(timeline);
  });
});
