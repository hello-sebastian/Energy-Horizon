import type { TimeSeriesPoint } from "../types";

/**
 * Issue #87 (solution (d), brief §4.2): data-layer carry-forward fill.
 *
 * Empty LTS buckets inside the fill range — from the FIRST real point through
 * the OPEN bucket containing `comparisonMoment` — receive flat carry-forward
 * points (`rawValue: 0`, cumulative held, `filled: true` provenance). Leading
 * gaps stay empty (never invent a first value); the cumulative is never
 * interpolated and never drops (a skipped reset week is just a no-data bucket
 * inside the range). The fill never extends past `comparisonMoment`, window 0's
 * nominal end (900/spec.md:240) or `timeline[]`.
 *
 * Pure ms arithmetic over the slot grid; slot membership uses the chart's
 * half-open containment rule ([slotStart, slotNextStart)), so bucket-start-
 * stamped points (issue #56) and off-grid points map to the same slot.
 */
export function fillGapsCarryForward(
  points: TimeSeriesPoint[],
  timeline: number[],
  comparisonMoment: number,
  window0EndMs: number
): TimeSeriesPoint[] {
  const firstPoint = points[0];
  if (firstPoint === undefined || timeline.length === 0) {
    return points;
  }

  const lastSlot = timeline.length - 1;

  /** Largest slot index whose start is ≤ ts, clamped to timeline[]. */
  const slotForTimestamp = (ts: number): number => {
    let i = 0;
    while (i < lastSlot && (timeline[i + 1] ?? 0) <= ts) i++;
    return i;
  };

  // Last slot inside window 0 (a slot belongs to window 0 iff start ≤ end).
  let windowEndSlot = 0;
  while (
    windowEndSlot < lastSlot &&
    (timeline[windowEndSlot + 1] ?? 0) <= window0EndMs
  ) {
    windowEndSlot++;
  }
  if ((timeline[0] ?? 0) > window0EndMs) {
    return points; // no slot inside window 0 — nothing to fill
  }

  const firstRealSlot = slotForTimestamp(firstPoint.timestamp);
  const fillEndSlot = Math.min(
    slotForTimestamp(comparisonMoment),
    windowEndSlot
  );
  if (fillEndSlot < firstRealSlot) {
    return points; // moment precedes the first real point — untouched
  }

  const output: TimeSeriesPoint[] = [];
  let held = firstPoint.value; // last real cumulative (filled buckets hold it)
  let nextReal = 0;

  for (let slot = firstRealSlot; slot <= fillEndSlot; slot++) {
    let emittedReal = false;
    while (nextReal < points.length) {
      const point = points[nextReal];
      if (point === undefined || slotForTimestamp(point.timestamp) !== slot) {
        break;
      }
      held = point.value;
      output.push(point); // real points pass through unchanged
      nextReal++;
      emittedReal = true;
    }
    if (!emittedReal) {
      // slot ≤ fillEndSlot ≤ lastSlot, so the slot start always exists.
      const slotStart = timeline[slot];
      if (slotStart === undefined) continue;
      output.push({
        timestamp: slotStart,
        value: held,
        rawValue: 0,
        filled: true
      });
    }
  }

  // Real points past the fill range pass through untouched — never dropped.
  while (nextReal < points.length) {
    const point = points[nextReal];
    if (point === undefined) break;
    output.push(point);
    nextReal++;
  }

  return output;
}
