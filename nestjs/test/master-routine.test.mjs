import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { routineGangsFor, routineHint } from "../dist/routines/routine.config.js";
import { TIMER_RULES } from "../dist/timers/timer.config.js";

describe("master suite routine", () => {
  it("labels gang 1 Room Utility, gang 2 Spotlight and gang 3 LED Profile", () => {
    const labels = routineGangsFor("master", 3).map((gang) => gang.label);
    assert.deepEqual(labels, ["Room Utility", "Spotlight", "LED Profile"]);
  });

  it("keeps Room Utility and LED Profile manual and the spotlight at 60 minutes", () => {
    const gangs = routineGangsFor("master", 3);
    assert.equal(gangs[0].noTimer, true);
    assert.deepEqual(gangs[1].stages, [60]);
    assert.equal(gangs[2].noTimer, true);
  });

  it("shows the 60-minute note the dashboard displays", () => {
    assert.equal(routineHint(routineGangsFor("master", 3)[1]), "60m → off");
  });

  it("derives timer rules for the master room type", () => {
    assert.deepEqual(TIMER_RULES.master[2].stages, [60]);
    assert.equal(TIMER_RULES.master[1].noTimer, true);
    assert.equal(TIMER_RULES.master[3].noTimer, true);
  });
});
