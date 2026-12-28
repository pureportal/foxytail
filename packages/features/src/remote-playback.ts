import type { ReceiverPlayback, RemoteCommand } from "@foxytail/contracts";
import { receive_remote_commands, report_remote_playback, type Api } from "@foxytail/sdk";
import type { VideoQueueStart } from "./video-queue.ts";

export function remoteSeriesStart({
  startEpisodeId,
  order,
  orderId,
  shuffle,
}: Extract<RemoteCommand, { type: "series" }>): VideoQueueStart {
  return {
    startEpisodeId: startEpisodeId ?? undefined,
    order: order ?? undefined,
    orderId: orderId ?? undefined,
    shuffle,
  };
}

type Wait = (millis: number) => Promise<void>;

const receiverRetryMillis = 5000;
const reportIntervalMillis = 1000;
const positionTolerance = 2;

export function receiveRemoteCommands(
  api: Api,
  name: string,
  handle: (command: RemoteCommand) => Promise<void>,
  fail: (error: unknown) => void,
  wait: Wait,
) {
  let active = true;
  void (async () => {
    while (active) {
      let commands: RemoteCommand[];
      try {
        ({ commands } = await receive_remote_commands(api, { name }));
      } catch (error) {
        if (!active) return;
        fail(error);
        await wait(receiverRetryMillis);
        continue;
      }
      for (const command of commands) {
        if (!active) return;
        await handle(command).catch(fail);
      }
    }
  })();
  return () => {
    active = false;
  };
}

type Report = { playback: ReceiverPlayback | null; at: number };

export function playbackReportDue(last: Report | null, next: Report) {
  if (!last) return true;
  if (!last.playback || !next.playback) return last.playback !== next.playback;
  const { position: before, ...previous } = last.playback;
  const { position, ...current } = next.playback;
  if (JSON.stringify(previous) !== JSON.stringify(current)) return true;
  const expected = before + (last.playback.paused ? 0 : (next.at - last.at) / 1000);
  return Math.abs(position - expected) > positionTolerance;
}

export function reportPlayback(api: Api, read: () => Promise<ReceiverPlayback | null>, wait: Wait) {
  let active = true;
  let last: Report | null = null;
  void (async () => {
    while (active) {
      try {
        const next = { playback: await read(), at: Date.now() };
        if (active && playbackReportDue(last, next)) {
          await report_remote_playback(api, { playback: next.playback });
          last = next;
        }
        await wait(reportIntervalMillis);
      } catch {
        last = null;
        await wait(receiverRetryMillis);
      }
    }
  })();
  return () => {
    active = false;
  };
}
