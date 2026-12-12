import { DateTime } from "luxon";
import { findTimelineSlotContainingInstant } from "../axis/now-marker-slot";
import type { WindowAggregation } from "../types";
import { buildTimelineSlots } from "./timeline-slots";

/**
 * FR-G: if “now” falls in a day/week/month bucket on the chart timeline and the aligned
 * current series has no LTS point there, repeat the last known cumulative value in-window.
 */
export function carryForwardCurrentCumulativeAtNow(
  alignedValues: (number | null)[],
  timeline: number[],
  nowMs: number,
  alignStartMs: number,
  windowStartMs: number,
  windowEndMs: number,
  aggregation: WindowAggregation,
  timeZone: string
): void {
  if (aggregation === "hour") {
    return;
  }
  if (timeline.length === 0 || alignedValues.length !== timeline.length) {
    return;
  }
  const prefix = buildTimelineSlots(
    new Date(windowStartMs),
    new Date(windowEndMs),
    aggregation,
    timeZone
  );
  const idx = findTimelineSlotContainingInstant(prefix, nowMs);
  if (idx < 0 || idx >= alignedValues.length) {
    return;
  }
  const t0 = timeline[0];
  const slotStart = timeline[idx];
  if (t0 === undefined || slotStart === undefined) return; // dead path: length- and range-checked above (911/TD-6)
  const alignedSlotStart = alignStartMs + (slotStart - t0);
  if (alignedSlotStart < windowStartMs || alignedSlotStart > windowEndMs) {
    return;
  }
  if (alignedValues[idx] != null) {
    return;
  }
  let last: number | null = null;
  for (let i = idx - 1; i >= 0; i--) {
    const v = alignedValues[i];
    if (v != null) {
      last = v;
      break;
    }
  }
  if (last == null) {
    return;
  }
  alignedValues[idx] = last;
}

/**
 * O(1) change-detection key for the carry-forward “now” slot, used by the
 * renderer's `update()` fast path (issue #80). Safety property: the key must
 * flip when — and never before — the slot containing `nowMs` changes, so the
 * key mirrors {@link buildTimelineSlots}' anchoring: day/month slots are
 * calendar buckets in `timeZone`; week slots step wall-clock weeks from
 * `windowStartMs` (Luxon `plus({ weeks: 1 })` and `diff` both count wall-clock
 * weeks across DST — pinned against the real slot builder by
 * tests/unit/now-marker.test.ts). Hour aggregation has no carry-forward
 * ({@link carryForwardCurrentCumulativeAtNow} early-returns) and a missing
 * window start means carry-forward never runs — both take the constant key 0.
 * The value is not a slot index; only its change pattern is consumed.
 */
export function carryForwardNowSlotKey(
  aggregation: WindowAggregation,
  windowStartMs: number | undefined,
  nowMs: number,
  timeZone: string
): number {
  if (aggregation === "hour" || windowStartMs == null) {
    return 0;
  }
  const zone = { zone: timeZone };
  const now = DateTime.fromMillis(nowMs, zone);
  if (aggregation === "day") {
    return now.startOf("day").toMillis();
  }
  if (aggregation === "month") {
    return now.startOf("month").toMillis();
  }
  return Math.floor(
    now.diff(DateTime.fromMillis(windowStartMs, zone), "weeks").weeks
  );
}

/**
 * “Now” on the shared comparison axis: bucket within **window 0** that contains `nowMs`, mapped to
 * `fullTimeline` index (006 FR-B / FR-G). Does not use the reference/longest calendar on the axis.
 */
export function findNowSlotIndexOnComparisonAxis(
  fullTimeline: number[],
  windowStartMs: number,
  windowEndMs: number,
  aggregation: WindowAggregation,
  timeZone: string,
  nowMs: number
): number {
  const prefix = buildTimelineSlots(
    new Date(windowStartMs),
    new Date(windowEndMs),
    aggregation,
    timeZone
  );
  if (prefix.length === 0 || fullTimeline.length === 0) {
    return -1;
  }
  const idx = findTimelineSlotContainingInstant(prefix, nowMs);
  if (idx < 0) {
    return -1;
  }
  return Math.min(idx, fullTimeline.length - 1);
}
