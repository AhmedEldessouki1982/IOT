import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  clockMinutes,
  isScheduleWindow,
  isWithinAnyWindow,
} from "../dist/common/schedule.types.js";
import { allScheduledGangs, windowsForGang } from "../dist/automation/relay-schedules.config.js";

describe("schedule windows", () => {
  it("parses 24-hour HH:mm clocks", () => {
    assert.equal(clockMinutes("00:00"), 0);
    assert.equal(clockMinutes("07:30"), 450);
    assert.equal(clockMinutes("23:30"), 1410);
    assert.equal(clockMinutes("24:00"), null);
    assert.equal(clockMinutes("07:60"), null);
    assert.equal(clockMinutes("7:30"), null);
  });

  it("validates window shape and rejects empty windows", () => {
    assert.equal(isScheduleWindow({ on: "18:00", off: "23:00" }), true);
    assert.equal(isScheduleWindow({ on: "18:00", off: "18:00" }), false);
    assert.equal(isScheduleWindow({ on: "bad", off: "23:00" }), false);
    assert.equal(isScheduleWindow(null), false);
  });

  it("handles an overnight window (on 19:00, off 07:00)", () => {
    const window = { on: "19:00", off: "07:00" };
    for (const minute of [420, 480, 720, 1080]) {
      assert.equal(isWithinAnyWindow(minute, [window]), false, `minute ${minute}`);
    }
    for (const minute of [1140, 1200, 1380, 0, 180, 360]) {
      assert.equal(isWithinAnyWindow(minute, [window]), true, `minute ${minute}`);
    }
  });

  it("handles a same-day window at minute precision", () => {
    const window = { on: "18:00", off: "23:30" };
    assert.equal(isWithinAnyWindow(1079, [window]), false); // 17:59
    assert.equal(isWithinAnyWindow(1080, [window]), true); // 18:00
    assert.equal(isWithinAnyWindow(1379, [window]), true); // 22:59
    assert.equal(isWithinAnyWindow(1409, [window]), true); // 23:29
    assert.equal(isWithinAnyWindow(1410, [window]), false); // 23:30
  });

  it("unions multiple daily windows", () => {
    const windows = [
      { on: "07:30", off: "08:30" },
      { on: "18:00", off: "23:00" },
    ];
    for (const minute of [449, 510, 1079, 1380]) {
      assert.equal(isWithinAnyWindow(minute, windows), false, `minute ${minute}`);
    }
    for (const minute of [450, 509, 1080, 1379]) {
      assert.equal(isWithinAnyWindow(minute, windows), true, `minute ${minute}`);
    }
  });
});

describe("committed relay schedules", () => {
  it("puts the Master Suite evening window on gang 1 (Room Utility)", () => {
    assert.deepEqual(windowsForGang("masterRoom", 1), [{ on: "18:00", off: "23:00" }]);
    assert.deepEqual(windowsForGang("masterRoom", 2), []);
    assert.deepEqual(windowsForGang("masterRoom", 3), []);
  });

  it("puts the Girl Room windows on gang 1 (Room Utility)", () => {
    assert.deepEqual(windowsForGang("girlRoom", 1), [
      { on: "07:30", off: "08:30" },
      { on: "18:00", off: "23:00" },
    ]);
    assert.deepEqual(windowsForGang("girlRoom", 2), []);
    assert.deepEqual(windowsForGang("girlRoom", 3), []);
  });

  it("puts the Omar Room evening window on gang 1 (Room Utility)", () => {
    assert.deepEqual(windowsForGang("omarRoom", 1), [{ on: "18:00", off: "23:00" }]);
    assert.deepEqual(windowsForGang("omarRoom", 2), []);
    assert.deepEqual(windowsForGang("omarRoom", 3), []);
  });

  it("does not schedule the dining utility from the registry", () => {
    assert.deepEqual(windowsForGang("diningRoom", 3), []);
    assert.equal(allScheduledGangs().length, 3);
  });
});
