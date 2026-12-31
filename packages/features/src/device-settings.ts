import type { components } from "@foxytail/contracts";
import {
  ApiError,
  get_current_device_settings,
  report_device_settings,
  type Api,
} from "@foxytail/sdk";
import type { AmbientSettings } from "./ambient-light.ts";
import type { OfflineQuality, OfflineSettings } from "./offline-library.ts";

type Schemas = components["schemas"];
export type DevicePlatform = Schemas["DevicePlatform"];
export type DeviceSettings = Schemas["DeviceSettings"];
export type DeviceSettingsSections = Schemas["DeviceSettingsSections"];
export type DevicePlayback = Schemas["PlaybackSettings"];
export type DeviceAmbient = Schemas["AmbientSettings"];
export type DeviceOffline = NonNullable<DeviceSettingsSections["offline"]>;
export type DeviceSection = keyof DeviceSettingsSections;
export type SubtitleFont = "sans-serif" | "serif" | "monospace";

const sections: DeviceSection[] = ["playback", "offline", "ambient", "updates"];

const deviceFonts: Record<SubtitleFont, DevicePlayback["subtitleFont"]> = {
  "sans-serif": "sans_serif",
  serif: "serif",
  monospace: "monospace",
};
const localFonts: Record<DevicePlayback["subtitleFont"], SubtitleFont> = {
  sans_serif: "sans-serif",
  serif: "serif",
  monospace: "monospace",
};
const deviceQualities: Record<OfflineQuality, DeviceOffline["quality"]> = {
  original: "original",
  "1080p": "full_hd",
  "720p": "hd",
};
const localQualities: Record<DeviceOffline["quality"], OfflineQuality> = {
  original: "original",
  full_hd: "1080p",
  hd: "720p",
};

export type LocalPlayback = {
  autoplayNext: boolean;
  skipIntros: boolean;
  maxQuality: number;
  subtitleSize: number;
  subtitlePosition: DevicePlayback["subtitlePosition"];
  subtitleStyle: DevicePlayback["subtitleStyle"];
  subtitleColor: DevicePlayback["subtitleColor"];
  subtitleFont: SubtitleFont;
  bufferAhead: number;
  bufferBehind: number;
};

export function devicePlayback(local: LocalPlayback): DevicePlayback {
  return {
    autoplayNext: local.autoplayNext,
    skipIntros: local.skipIntros,
    maxQuality: local.maxQuality,
    subtitleSize: local.subtitleSize,
    subtitlePosition: local.subtitlePosition,
    subtitleStyle: local.subtitleStyle,
    subtitleColor: local.subtitleColor,
    subtitleFont: deviceFonts[local.subtitleFont],
    bufferAhead: local.bufferAhead,
    bufferBehind: local.bufferBehind,
  };
}

export function localPlayback(device: DevicePlayback): LocalPlayback {
  return {
    autoplayNext: device.autoplayNext,
    skipIntros: device.skipIntros,
    maxQuality: device.maxQuality,
    subtitleSize: device.subtitleSize,
    subtitlePosition: device.subtitlePosition,
    subtitleStyle: device.subtitleStyle,
    subtitleColor: device.subtitleColor,
    subtitleFont: localFonts[device.subtitleFont],
    bufferAhead: device.bufferAhead,
    bufferBehind: device.bufferBehind,
  };
}

export function deviceOffline(local: OfflineSettings): DeviceOffline {
  return {
    quality: deviceQualities[local.quality],
    wifiOnly: local.wifi_only,
    smartDownloads: local.smart_downloads,
  };
}

export function localOffline(device: DeviceOffline): OfflineSettings {
  return {
    quality: localQualities[device.quality],
    wifi_only: device.wifiOnly,
    smart_downloads: device.smartDownloads,
  };
}

export function deviceAmbient(local: AmbientSettings): DeviceAmbient {
  return {
    enabled: local.enabled,
    mode: local.mode,
    brightness: local.brightness,
    smoothingMs: local.smoothingMs,
    delayMs: local.delayMs,
    blackBars: local.blackBars,
    controllers: local.controllers,
  };
}

export function localAmbient(device: DeviceAmbient): AmbientSettings {
  return {
    enabled: device.enabled,
    mode: device.mode,
    brightness: device.brightness,
    smoothingMs: device.smoothingMs,
    delayMs: device.delayMs,
    blackBars: device.blackBars,
    controllers: device.controllers,
  };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

export type DeviceSettingsStore = {
  platform: DevicePlatform;
  read(): Promise<DeviceSettingsSections>;
  apply(settings: DeviceSettingsSections): Promise<void>;
};

export type DeviceSettingsState = {
  settings: DeviceSettingsSections;
  bufferLimited: boolean;
};

export class DeviceSettingsSync {
  private revision: number | null = null;
  private synced = new Map<DeviceSection, string>();
  private pending: Promise<void> = Promise.resolve();
  private listeners = new Set<(state: DeviceSettingsState) => void>();
  private state: DeviceSettingsState | null = null;
  private readonly api: Api;
  private readonly store: DeviceSettingsStore;

  constructor(api: Api, store: DeviceSettingsStore) {
    this.api = api;
    this.store = store;
  }

  get current() {
    return this.state;
  }

  subscribe(listener: (state: DeviceSettingsState) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  sync() {
    const next = this.pending.then(() => this.run());
    this.pending = next.catch(() => undefined);
    return next;
  }

  private async run() {
    const remote = await get_current_device_settings(this.api);
    if (remote && remote.revision !== this.revision) await this.adopt(remote);
    else if (remote && remote.bufferLimited !== this.state?.bufferLimited) this.publish(remote);
    const local = await this.store.read();
    const changed = Object.fromEntries(
      sections.flatMap((section) => {
        const value = local[section];
        return value && canonical(value) !== this.synced.get(section) ? [[section, value]] : [];
      }),
    ) as DeviceSettingsSections;
    if (Object.keys(changed).length === 0) return;
    try {
      this.record(
        await report_device_settings(this.api, {
          platform: this.store.platform,
          settings: changed,
        }),
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "approval_required" && remote)) throw error;
      await this.adopt(remote);
    }
  }

  private async adopt(remote: DeviceSettings) {
    await this.store.apply(remote.settings);
    this.record(remote);
  }

  private record(saved: DeviceSettings) {
    this.revision = saved.revision;
    this.synced = new Map(
      sections.flatMap((section) => {
        const value = saved.settings[section];
        return value ? [[section, canonical(value)] as const] : [];
      }),
    );
    this.publish(saved);
  }

  private publish(saved: DeviceSettings) {
    this.state = {
      settings: saved.settings,
      bufferLimited: saved.bufferLimited,
    };
    for (const listener of this.listeners) listener(this.state);
  }
}
