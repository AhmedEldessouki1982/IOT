import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DeviceGateway } from "../device/device.gateway";
import { DeviceService } from "../device/device.service";
import { MqttConnectionService } from "../mqtt/mqtt-connection.service";
import {
  GangSchedule,
  getRoutineForRoomType,
} from "../routines/routine.config";
import {
  SonoffGang,
  SonoffRegistryService,
} from "../sonoff/sonoff-registry.service";

/** Home timezone used when `SCHEDULE_TIME_ZONE` is not set. */
const DEFAULT_TIME_ZONE = "Africa/Cairo";

/**
 * True when `hour` (0-23) falls inside the schedule's ON window.
 *
 * A window whose off hour is lower than its on hour wraps over midnight, so
 * `onHour: 19, offHour: 7` is ON from 19:00 until 06:59 and OFF from 07:00
 * until 18:59.
 */
export function isWithinSchedule(
  hour: number,
  schedule: GangSchedule,
): boolean {
  if (schedule.onHour === schedule.offHour) return false;
  return schedule.onHour < schedule.offHour
    ? hour >= schedule.onHour && hour < schedule.offHour
    : hour >= schedule.onHour || hour < schedule.offHour;
}

/**
 * Local hour of `now` in `timeZone`. The backend container may run in UTC, so
 * the schedule never trusts the process clock's zone — it asks ICU for the
 * home timezone explicitly.
 */
export function localHour(timeZone: string, now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(now),
  );
}

interface ScheduledGang {
  gang: SonoffGang;
  schedule: GangSchedule;
}

/**
 * Switches gangs that carry a daily window in their routine preset
 * (`routine.config.ts` -> `GangRoutine.schedule`).
 *
 * This is data-driven: adding a scheduled circuit means adding a `schedule` to
 * that gang's preset, never new code. The backend owns the clock (not the
 * Tasmota switch), so the window follows the home timezone and survives a
 * device reflash or a factory reset.
 */
@Injectable()
export class DailyScheduleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DailyScheduleService.name);
  private readonly timeZone: string;
  private readonly scheduled: ScheduledGang[];
  /** Last ON/OFF this service applied per device, to publish only on a change. */
  private readonly applied = new Map<string, boolean>();
  private interval?: NodeJS.Timeout;

  constructor(
    config: ConfigService,
    private readonly mqtt: MqttConnectionService,
    private readonly registry: SonoffRegistryService,
    private readonly deviceService: DeviceService,
    private readonly gateway: DeviceGateway,
  ) {
    this.timeZone =
      config.get<string>("SCHEDULE_TIME_ZONE")?.trim() || DEFAULT_TIME_ZONE;

    this.scheduled = this.registry.getGangs().flatMap((gang) => {
      const rule = getRoutineForRoomType(gang.roomType)?.gangs.find(
        (entry) => entry.gang === gang.gang,
      );
      return rule?.schedule ? [{ gang, schedule: rule.schedule }] : [];
    });

    for (const { gang, schedule } of this.scheduled) {
      this.logger.log(
        `Daily schedule ${gang.deviceId}: on ${schedule.onHour}:00, ` +
          `off ${schedule.offHour}:00 (${this.timeZone})`,
      );
    }
  }

  onModuleInit(): void {
    if (this.scheduled.length === 0) return;
    // Re-arm on every (re)connect: a broker outage may have spanned a boundary.
    this.mqtt.onConnect(() => this.start());
  }

  onModuleDestroy(): void {
    if (this.interval) clearInterval(this.interval);
  }

  private start(): void {
    if (this.interval) clearInterval(this.interval);
    // Re-assert after a reconnect even when the window did not change, so a
    // relay toggled while the backend was away is corrected.
    this.applied.clear();
    this.tick();
    this.interval = setInterval(() => this.tick(), 60_000);
  }

  private tick(): void {
    const hour = localHour(this.timeZone);

    for (const { gang, schedule } of this.scheduled) {
      const shouldBeOn = isWithinSchedule(hour, schedule);
      if (this.applied.get(gang.deviceId) === shouldBeOn) continue;

      const current = this.deviceService.getState(gang.deviceId)?.state.on;
      this.applied.set(gang.deviceId, shouldBeOn);
      if (current === shouldBeOn) continue;

      this.deviceService.sendCommand(gang.deviceId, { on: shouldBeOn });
      if (
        this.deviceService.setState(gang.deviceId, {
          type: "switch",
          state: { on: shouldBeOn },
        })
      ) {
        const state = this.deviceService.getState(gang.deviceId);
        if (state) this.gateway.broadcast(state);
      }

      this.logger.log(
        `Daily schedule ${gang.deviceId}: ${shouldBeOn ? "ON" : "OFF"} ` +
          `at ${hour}:00 (on ${schedule.onHour}:00, off ${schedule.offHour}:00)`,
      );
    }
  }
}
