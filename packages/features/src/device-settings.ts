import type { components } from "@foxytail/contracts";
import { ApiError, device_settings_current, device_settings_report, type Api } from "@foxytail/sdk";
import type { AmbientSettings } from "./ambient-light.ts";

type Schemas = components["schemas"];
export type DevicePlatform = Schemas["DevicePlatform"];
export type DeviceSettings = Schemas["DeviceSettings"];
export type DeviceSettingsSections = Schemas["DeviceSettingsSections"];
export type DevicePlayback = Schemas["PlaybackSettings"];
export type DeviceAmbient = Schemas["AmbientSettings"];
export type DeviceSection = keyof DeviceSettingsSections;

const sections: DeviceSection[] = ["playback", "offline", "ambient", "updates"];

type LanguageChoice = {
  audioLanguage: string;
  subtitleLanguage: string;
  forcedSubtitles: boolean;
};

export type LocalPlayback = {
  languages: Record<"movies" | "series" | "anime", LanguageChoice>;
  autoplayNext: boolean;
  skipIntros: boolean;
  maxQuality: number;
  subtitleSize: number;
  subtitlePosition: DevicePlayback["subtitle_position"];
  subtitleStyle: DevicePlayback["subtitle_style"];
  subtitleColor: DevicePlayback["subtitle_color"];
  subtitleFont: DevicePlayback["subtitle_font"];
  bufferAhead: number;
  bufferBehind: number;
};

const deviceLanguage = (language: LanguageChoice) => ({
  audio_language: language.audioLanguage,
  subtitle_language: language.subtitleLanguage,
  forced_subtitles: language.forcedSubtitles,
});

const localLanguage = (language: DevicePlayback["languages"]["movies"]): LanguageChoice => ({
  audioLanguage: language.audio_language,
  subtitleLanguage: language.subtitle_language,
  forcedSubtitles: language.forced_subtitles,
});

export function devicePlayback(local: LocalPlayback): DevicePlayback {
  return {
    languages: {
      movies: deviceLanguage(local.languages.movies),
      series: deviceLanguage(local.languages.series),
      anime: deviceLanguage(local.languages.anime),
    },
    autoplay_next: local.autoplayNext,
    skip_intros: local.skipIntros,
    max_quality: local.maxQuality,
    subtitle_size: local.subtitleSize,
    subtitle_position: local.subtitlePosition,
    subtitle_style: local.subtitleStyle,
    subtitle_color: local.subtitleColor,
    subtitle_font: local.subtitleFont,
    buffer_ahead: local.bufferAhead,
    buffer_behind: local.bufferBehind,
  };
}

export function localPlayback(device: DevicePlayback): LocalPlayback {
  return {
    languages: {
      movies: localLanguage(device.languages.movies),
      series: localLanguage(device.languages.series),
      anime: localLanguage(device.languages.anime),
    },
    autoplayNext: device.autoplay_next,
    skipIntros: device.skip_intros,
    maxQuality: device.max_quality,
    subtitleSize: device.subtitle_size,
    subtitlePosition: device.subtitle_position,
    subtitleStyle: device.subtitle_style,
    subtitleColor: device.subtitle_color,
    subtitleFont: device.subtitle_font,
    bufferAhead: device.buffer_ahead,
    bufferBehind: device.buffer_behind,
  };
}

export function deviceAmbient(local: AmbientSettings): DeviceAmbient {
  return {
    enabled: local.enabled,
    mode: local.mode,
    brightness: local.brightness,
    smoothing_ms: local.smoothingMs,
    black_bars: local.blackBars,
    controllers: local.controllers.map(({ ledCount, ...controller }) => ({
      ...controller,
      led_count: ledCount,
    })),
  };
}

export function localAmbient(device: DeviceAmbient): AmbientSettings {
  return {
    enabled: device.enabled,
    mode: device.mode,
    brightness: device.brightness,
    smoothingMs: device.smoothing_ms,
    blackBars: device.black_bars,
    controllers: device.controllers.map(({ led_count, ...controller }) => ({
      ...controller,
      ledCount: led_count,
    })),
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
    const remote = await device_settings_current(this.api);
    if (remote && remote.revision !== this.revision) await this.adopt(remote);
    else if (remote && remote.buffer_limited !== this.state?.bufferLimited) this.publish(remote);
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
        await device_settings_report(this.api, {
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
      bufferLimited: saved.buffer_limited,
    };
    for (const listener of this.listeners) listener(this.state);
  }
}
