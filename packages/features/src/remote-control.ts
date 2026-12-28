import type { ReceiverPlayback, RemoteCommand, RemoteReceiver } from "@foxytail/contracts";
import { allPages, control_playback, list_playback_devices, type Api } from "@foxytail/sdk";

const refreshMillis = 2000;
const settleMillis = 3000;
const stopTimeoutMillis = 8000;
const stopCheckMillis = 500;

export const remoteSkipSeconds = { back: -10, forward: 30 } as const;

type Pending = { playback: ReceiverPlayback | null; at: number };

export type RemoteControlState = {
  receivers: RemoteReceiver[] | null;
  readAt: number;
  error: unknown;
};

function wait(millis: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, millis));
}

function loadReceivers(api: Api) {
  return allPages((query) => list_playback_devices(api, query));
}

export function receiverPosition(playback: ReceiverPlayback, elapsedMillis: number) {
  const position = playback.position + (playback.paused ? 0 : elapsedMillis / 1000);
  return Math.max(0, playback.duration == null ? position : Math.min(position, playback.duration));
}

function advanced(playback: ReceiverPlayback, elapsedMillis: number): ReceiverPlayback {
  return { ...playback, position: receiverPosition(playback, elapsedMillis) };
}

export function commandedPlayback(
  playback: ReceiverPlayback,
  command: RemoteCommand,
): ReceiverPlayback | null {
  switch (command.type) {
    case "stop":
      return null;
    case "pause":
      return { ...playback, paused: true };
    case "resume":
      return { ...playback, paused: false };
    case "seek":
      return { ...playback, position: command.position };
    case "skip":
      return advanced({ ...playback, position: playback.position + command.seconds }, 0);
    case "volume":
      return { ...playback, volume: command.level };
    case "audio":
      return {
        ...playback,
        audio: playback.audio.map((track) => ({ ...track, selected: track.id === command.track })),
      };
    case "subtitles":
      return {
        ...playback,
        subtitles: playback.subtitles.map((track) => ({
          ...track,
          selected: track.id === command.track,
        })),
      };
    default:
      return playback;
  }
}

export class RemoteControl {
  private state: RemoteControlState = { receivers: null, readAt: 0, error: null };
  private pending = new Map<string, Pending>();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private api: Api;
  private now: () => number;

  constructor(api: Api, now: () => number = Date.now) {
    this.api = api;
    this.now = now;
  }

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      this.timer = setInterval(() => void this.refresh(), refreshMillis);
      void this.refresh();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) clearInterval(this.timer);
    };
  };

  async refresh() {
    try {
      const receivers = await loadReceivers(this.api);
      this.publish({ receivers: this.settled(receivers), readAt: this.now(), error: null });
    } catch (error) {
      this.publish({ ...this.state, error });
    }
  }

  async send(receiver: string, command: RemoteCommand) {
    const at = this.now();
    const receivers = this.state.receivers?.map((entry) => ({
      ...entry,
      playback: entry.playback && advanced(entry.playback, at - this.state.readAt),
    }));
    const playback = receivers?.find((entry) => entry.id === receiver)?.playback;
    if (receivers && playback) {
      this.pending.set(receiver, { playback: commandedPlayback(playback, command), at });
      this.publish({ receivers: this.settled(receivers), readAt: at, error: null });
    }
    try {
      await control_playback(this.api, { id: receiver }, { command });
    } catch (error) {
      this.pending.delete(receiver);
      throw error;
    }
  }

  private settled(receivers: RemoteReceiver[]): RemoteReceiver[] {
    return receivers.map((receiver) => {
      const pending = this.pending.get(receiver.id);
      if (!pending) return receiver;
      const elapsed = this.now() - pending.at;
      if (elapsed < settleMillis)
        return { ...receiver, playback: pending.playback && advanced(pending.playback, elapsed) };
      this.pending.delete(receiver.id);
      return receiver;
    });
  }

  private publish(state: RemoteControlState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

export async function takeOverPlayback(api: Api, receiver: RemoteReceiver) {
  const find = async () =>
    (await loadReceivers(api)).find((entry) => entry.id === receiver.id)?.playback ?? null;
  const playback = await find();
  if (!playback) throw new Error(`Nothing is playing on ${receiver.name}.`);
  await control_playback(api, { id: receiver.id }, { command: { type: "stop" } });
  const deadline = Date.now() + stopTimeoutMillis;
  while (Date.now() < deadline && (await find())) await wait(stopCheckMillis);
  return playback;
}
