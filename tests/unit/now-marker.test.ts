import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { buildTimelineSlots } from "../../src/card/timeline/timeline-slots";
import { carryForwardNowSlotKey } from "../../src/card/timeline/now-marker";
import { findTimelineSlotContainingInstant } from "../../src/card/axis/now-marker-slot";
import type { WindowAggregation } from "../../src/card/types";

/**
 * Issue #80: the renderer's `update()` fast path uses `carryForwardNowSlotKey`
 * as an O(1) stand-in for the carry-forward "now" slot lookup. Safety property
 * pinned here: across DST transitions the key must flip when — and never
 * without — the slot containing the instant changes, where "the slot" is what
 * the real `buildTimelineSlots` + `findTimelineSlotContainingInstant` pair
 * computes. A key flipping too rarely would let the fast path skip a needed
 * re-render (stale chart); flipping too often merely costs an extra pass.
 */

const HOUR_MS = 3600000;

function assertKeyFlipsWithSlot(
  aggregation: WindowAggregation,
  windowStartIso: string,
  windowEndIso: string,
  timeZone: string,
  stepMs: number
): void {
  const zone = { zone: timeZone };
  const start = DateTime.fromISO(windowStartIso, zone);
  const end = DateTime.fromISO(windowEndIso, zone);
  const slots = buildTimelineSlots(
    start.toJSDate(),
    end.toJSDate(),
    aggregation,
    timeZone
  );
  expect(slots.length, "slot grid must be non-trivial").toBeGreaterThan(1);
  const windowStartMs = slots[0];

  let keyFlips = 0;
  let slotFlips = 0;
  let prevKey = carryForwardNowSlotKey(
    aggregation,
    windowStartMs,
    start.toMillis(),
    timeZone
  );
  let prevOrdinal = findTimelineSlotContainingInstant(slots, start.toMillis());
  expect(prevOrdinal).toBe(0);

  for (
    let nowMs = start.toMillis() + stepMs;
    nowMs <= end.toMillis();
    nowMs += stepMs
  ) {
    const key = carryForwardNowSlotKey(aggregation, windowStartMs, nowMs, timeZone);
    const ordinal = findTimelineSlotContainingInstant(slots, nowMs);
    expect(
      ordinal,
      `no slot contains ${new Date(nowMs).toISOString()}`
    ).toBeGreaterThanOrEqual(0);
    if (key !== prevKey) keyFlips++;
    if (ordinal !== prevOrdinal) {
      slotFlips++;
      // Safety: a slot change must always be visible to the fast path.
      expect(
        key,
        `slot boundary at ${new Date(nowMs).toISOString()} not reflected in key`
      ).not.toBe(prevKey);
    }
    prevKey = key;
    prevOrdinal = ordinal;
  }

  // Exactness: the key must not flip without the slot flipping either (a key
  // offset from the slot grid would drift — e.g. Luxon wall-clock week
  // arithmetic changing under a dependency upgrade).
  expect(keyFlips).toBe(slotFlips);
}

describe("carryForwardNowSlotKey (issue #80 fast path)", () => {
  it("day aggregation: tracks slot flips across a DST spring-forward", () => {
    // America/New_York springs forward 2026-03-08.
    assertKeyFlipsWithSlot(
      "day",
      "2026-03-01T00:00:00",
      "2026-03-15T00:00:00",
      "America/New_York",
      6 * HOUR_MS
    );
  });

  it("week aggregation: tracks slot flips across a DST spring-forward", () => {
    assertKeyFlipsWithSlot(
      "week",
      "2026-03-02T00:00:00",
      "2026-04-02T00:00:00",
      "America/New_York",
      6 * HOUR_MS
    );
  });

  it("week aggregation: tracks slot flips across a DST fall-back", () => {
    // America/New_York falls back 2026-11-01.
    assertKeyFlipsWithSlot(
      "week",
      "2026-10-05T00:00:00",
      "2026-11-16T00:00:00",
      "America/New_York",
      6 * HOUR_MS
    );
  });

  it("month aggregation: tracks slot flips across a DST transition", () => {
    assertKeyFlipsWithSlot(
      "month",
      "2026-01-01T00:00:00",
      "2026-05-01T00:00:00",
      "America/New_York",
      12 * HOUR_MS
    );
  });

  it("hour aggregation: tracks slot flips across a DST spring-forward", () => {
    // Issue #80 safety, hour grain: the key must flip with every hour slot —
    // including across the 2026-03-08 spring-forward gap — so the fast path
    // never serves a stale carried-forward value.
    assertKeyFlipsWithSlot(
      "hour",
      "2026-03-07T00:00:00",
      "2026-03-09T00:00:00",
      "America/New_York",
      HOUR_MS / 4
    );
  });

  it("missing window start: constant key (carry-forward guard never passes)", () => {
    const now = Date.UTC(2026, 0, 15, 12);
    expect(carryForwardNowSlotKey("day", undefined, now, "UTC")).toBe(0);
    expect(carryForwardNowSlotKey("week", undefined, now, "UTC")).toBe(0);
    expect(carryForwardNowSlotKey("month", undefined, now, "UTC")).toBe(0);
  });
});
