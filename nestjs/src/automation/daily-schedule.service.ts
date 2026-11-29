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
  formatClock,
  isWithinAnyWindow,
  localMinutes,
  ScheduleWindow,
} from "../common/schedule.types";
import { getRoutineForRoomType } from "../routines/routine.config";
import { windowsForGang } from "./relay-schedules.config";
import {
  SonoffGang,
  SonoffRegistryService,
} from "../sonoff/sonoff-registry.service";

/** Home timezone used when `SCHEDULE_TIME_ZONE` is not set. */
const DEFAULT_TIME_ZONE = "Africa/Cairo";

interface ScheduledGang {
  gang: SonoffGang;
  windows: ScheduleWindow[];
}

/**
 * Switches gangs that carry a daily window either in their routine preset
 * (`routine.config.ts` -> `GangRoutine.schedule`) or in the committed relay
 * schedule config (`relay-schedules.config.ts`).
 *
 * This is data-driven: adding a scheduled circuit means adding a window to one
 * of those two config files, never new code. The backend owns the clock (not
 * the Tasmota switch), so the window follows the home timezone and survives a
 * device reflash or a factory reset.
 *
 * A manual OFF during an ON window is respected until the next boundary: the
 * service publishes only on a desired-state change, and re-asserts only on
 * reconnect/restart.
 */
@Injectable()
export class DailyScheduleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DailyScheduleService.name);
  private readonly timeZone: string;
  private readonly scheduled: ScheduledGang[];
  /** Last ON/OFF this service applied per device, to publish only on a change. */
  private readonly applied = new Map<string, boolean>();
  private timeout?: NodeJS.Timeout;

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
      const preset = getRoutineForRoomType(gang.roomType)?.gangs.find(
        (entry) => entry.gang === gang.gang,
      );
      const windows = [
        ...windowsForGang(gang.switchId, gang.gang),
        ...(preset?.schedule ? [preset.schedule] : []),
      ];
      return windows.length ? [{ gang, windows }] : [];
    });

    for (const { gang, windows } of this.scheduled) {
      const summary = windows
        .map((window) => `${window.on}→${window.off}`)
        .join(", ");
      this.logger.log(
        `Daily schedule ${gang.deviceId}: ${summary} (${this.timeZone})`,
      );
    }
  }

  onModuleInit(): void {
    if (this.scheduled.length === 0) return;
    // Re-arm on every (re)connect: a broker outage may have spanned a boundary.
    this.mqtt.onConnect(() => this.start());
  }

  onModuleDestroy(): void {
    if (this.timeout) clearTimeout(this.timeout);
  }

  /** Align the first and every subsequent tick to a local minute boundary. */
  private start(): void {
    if (this.timeout) clearTimeout(this.timeout);
    // Re-assert after a reconnect even when the window did not change, so a
    // relay toggled while the backend was away is corrected.
    this.applied.clear();
    this.tick();
    this.armNextMinute();
  }

  private armNextMinute(): void {
    const milliseconds = 60_000 - (Date.now() % 60_000);
    this.timeout = setTimeout(() => {
      this.tick();
      this.armNextMinute();
    }, milliseconds + 5);
  }

  private tick(): void {
    const now = localMinutes(this.timeZone);

    for (const { gang, windows } of this.scheduled) {
      const shouldBeOn = isWithinAnyWindow(now, windows);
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

      const summary = windows
        .map((window) => `on ${window.on} → off ${window.off}`)
        .join("; ");
      this.logger.log(
        `Daily schedule ${gang.deviceId}: ${shouldBeOn ? "ON" : "OFF"} ` +
          `at ${formatClock(now)} (${summary})`,
      );
    }
  }
}
