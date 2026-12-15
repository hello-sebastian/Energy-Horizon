import type { TimeSeriesPoint } from "../types";
import { findTimelineSlotContainingInstant } from "../axis/now-marker-slot";

/**
 * Issue #87 (solution (d), decision D1): the panel's reference anchor — the
 * cumulative of the reference point whose aligned timestamp falls in the
 * `comparisonMoment` slot's bucket, using the same half-open rule
 * `[expectedTs, slotEndAbs)` and the same bucket-boundary source
 * (`timeline[]` + `alignStartMs`) as the renderer's `alignSeriesOnTimeline`,
 * so panel and chart agree by construction (structural equality, not two
 * rules that happen to agree — the skew variant must not survive).
 *
 * `undefined` on a reference hole at the comparison moment (the panel
 * degrades to its placeholder; the chart draws no reference dot).
 *
 * Slot selection reuses {@link findTimelineSlotContainingInstant} — the same
 * containment function the renderer uses for the today slot (directly and via
 * `findNowSlotIndexOnComparisonAxis`). `comparisonMoment` is pre-clamped by
 * the pipeline to `min(now, endOfWindow0)`, so it always lands inside window
 * 0's slot range.
 */
export function referenceCumulativeAtComparisonMoment(
  refPoints: TimeSeriesPoint[],
  timeline: number[],
  comparisonMoment: number,
  alignStartMs: number
): number | undefined {
  if (refPoints.length === 0 || timeline.length === 0) {
    return undefined;
  }
  const slotIdx = findTimelineSlotContainingInstant(timeline, comparisonMoment);
  if (slotIdx === -1) {
    return undefined;
  }
  // Same boundary source and half-open rule as alignSeriesOnTimeline: slot i
  // covers [alignStartMs + (timeline[i] - timeline[0]), alignStartMs +
  // (timeline[i+1] - timeline[0])) in the series' own coordinates; the last
  // slot runs expectedTs + slotDuration. `?? 0` fallbacks are dead paths
  // (length/range checked above) — 911/TD-6 compiler guards.
  const timelineStart = timeline[0] ?? 0;
  const slotDuration =
    timeline.length > 1
      ? (timeline[timeline.length - 1] ?? 0) -
        (timeline[timeline.length - 2] ?? 0)
      : 86400000;
  const expectedTs = alignStartMs + ((timeline[slotIdx] ?? 0) - timelineStart);
  const slotEndAbs =
    slotIdx + 1 < timeline.length
      ? alignStartMs + ((timeline[slotIdx + 1] ?? 0) - timelineStart)
      : expectedTs + slotDuration;
  for (const point of refPoints) {
    if (point.timestamp >= expectedTs && point.timestamp < slotEndAbs) {
      return point.value;
    }
  }
  return undefined; // reference hole at the comparison moment
}
