import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isWithinSchedule,
  localHour,
} from "../dist/automation/daily-schedule.service.js";

describe("daily schedule window", () => {
  it("handles an overnight window (on 19:00, off 07:00)", () => {
    const diningUtility = { onHour: 19, offHour: 7 };
    for (const hour of [7, 8, 12, 18]) {
      assert.equal(isWithinSchedule(hour, diningUtility), false, `hour ${hour}`);
    }
    for (const hour of [19, 20, 23, 0, 3, 6]) {
      assert.equal(isWithinSchedule(hour, diningUtility), true, `hour ${hour}`);
    }
  });

  it("handles a same-day window", () => {
    const workHours = { onHour: 9, offHour: 17 };
    assert.equal(isWithinSchedule(8, workHours), false);
    assert.equal(isWithinSchedule(9, workHours), true);
    assert.equal(isWithinSchedule(16, workHours), true);
    assert.equal(isWithinSchedule(17, workHours), false);
  });

  it("never reports an empty window as on", () => {
    assert.equal(isWithinSchedule(12, { onHour: 12, offHour: 12 }), false);
  });

  it("resolves the home local hour regardless of the process timezone", () => {
    // Cairo is UTC+3 during DST (late October 2026).
    assert.equal(localHour("Africa/Cairo", new Date("2026-10-24T17:30:00Z")), 20);
    // Midnight must read 00, never 24.
    assert.equal(localHour("Africa/Cairo", new Date("2026-10-24T21:00:00Z")), 0);
  });
});
