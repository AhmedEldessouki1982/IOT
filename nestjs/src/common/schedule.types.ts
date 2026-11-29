/**
 * Shared types and helpers for clock-driven relay windows.
 *
 * A window is a half-open local interval `[on, off)`: at exactly `off` the
 * relay must be off. Windows shorter than a full day can wrap midnight
 * (e.g. 19:00 -> 07:00).
 */

export interface ScheduleWindow {
  /** Local time to switch ON, 24-hour `HH:mm`. */
  on: string;
  /** Local time to switch OFF, 24-hour `HH:mm`. */
  off: string;
}

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes since local midnight, or `null` for a malformed clock value. */
export function clockMinutes(value: string): number | null {
  const match = CLOCK.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** True for a well-formed `HH:mm` pair with different endpoints. */
export function isScheduleWindow(value: unknown): value is ScheduleWindow {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const window = value as ScheduleWindow;
  const on = clockMinutes(window.on);
  const off = clockMinutes(window.off);
  return on !== null && off !== null && on !== off;
}

/** True when a minute of the local day falls inside a window. */
export function isWithinWindow(
  minuteOfDay: number,
  window: ScheduleWindow,
): boolean {
  const on = clockMinutes(window.on);
  const off = clockMinutes(window.off);
  if (on === null || off === null || on === off) return false;
  return on < off
    ? minuteOfDay >= on && minuteOfDay < off
    : minuteOfDay >= on || minuteOfDay < off;
}

/** True when a minute falls inside any of a gang's windows. */
export function isWithinAnyWindow(
  minuteOfDay: number,
  windows: readonly ScheduleWindow[],
): boolean {
  return windows.some((window) => isWithinWindow(minuteOfDay, window));
}

/** Local minute of the day in `timeZone`, independent of the process zone. */
export function localMinutes(
  timeZone: string,
  now: Date = new Date(),
): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(
    parts.find((part) => part.type === "minute")?.value ?? 0,
  );
  return hour * 60 + minute;
}

/** Render a minute of the day back as `HH:mm` for logs and hints. */
export function formatClock(minuteOfDay: number): string {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
