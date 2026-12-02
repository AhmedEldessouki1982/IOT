import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getRoutineForRoomType,
  routineGangsFor,
  routineHint,
} from "../dist/routines/routine.config.js";
import { TIMER_RULES } from "../dist/timers/timer.config.js";

describe("reception routine", () => {
  it("keeps the agreed LED profile timers and the spotlight window", () => {
    const gangs = routineGangsFor("reception", 3);
    assert.equal(gangs.length, 3);
    assert.deepEqual(gangs[0].stages, [120]);
    assert.deepEqual(gangs[1].stages, [60]);
    assert.deepEqual(gangs[2].schedule, { on: "18:00", off: "23:55" });
    assert.equal(gangs[2].noTimer, true);
  });

  it("shows the timer notes the dashboard displays", () => {
    const gangs = getRoutineForRoomType("reception").gangs;
    assert.equal(routineHint(gangs[0]), "120m → off");
    assert.equal(routineHint(gangs[1]), "60m → off");
    assert.equal(routineHint(gangs[2]), "Daily on 18:00 → off 23:55");
  });

  it("derives timer rules for the reception room type", () => {
    assert.deepEqual(TIMER_RULES.reception[1].stages, [120]);
    assert.deepEqual(TIMER_RULES.reception[2].stages, [60]);
    assert.equal(TIMER_RULES.reception[3].noTimer, true);
  });
});
