/**
 * Clock windows for gangs that do not belong to a routine preset.
 *
 * These are committed config (unlike the switch registry in `.env`) so the
 * schedule survives a fresh checkout and needs no per-server setup. Only the
 * gangs listed here are driven by the clock; every other relay stays manual or
 * follows its routine preset.
 *
 * Windows are half-open `[on, off)`, local to `SCHEDULE_TIME_ZONE`.
 * A gang may have several windows per day (e.g. Girl Room g3).
 */
import { ScheduleWindow } from "../common/schedule.types";

export type RelaySchedules = Record<string, Record<number, ScheduleWindow[]>>;

export const RELAY_SCHEDULES: RelaySchedules = {
  masterRoom: {
    1: [{ on: "18:00", off: "23:00" }],
  },
  girlRoom: {
    1: [
      { on: "07:30", off: "08:30" },
      { on: "18:00", off: "23:00" },
    ],
  },
  omarRoom: {
    1: [{ on: "18:00", off: "23:00" }],
  },
};

/** Windows configured for one gang, or an empty array. */
export function windowsForGang(
  switchId: string,
  gang: number,
): readonly ScheduleWindow[] {
  return RELAY_SCHEDULES[switchId]?.[gang] ?? [];
}

/** Every configured schedule, flattened for startup logging/tests. */
export function allScheduledGangs(): ReadonlyArray<{
  switchId: string;
  gang: number;
  windows: readonly ScheduleWindow[];
}> {
  return Object.entries(RELAY_SCHEDULES).flatMap(([switchId, gangs]) =>
    Object.entries(gangs).map(([gang, windows]) => ({
      switchId,
      gang: Number(gang),
      windows,
    })),
  );
}
