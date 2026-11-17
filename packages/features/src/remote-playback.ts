import type { RemoteCommand, RemoteReceiver } from "@foxytail/contracts";
import { remote_receive, remote_receivers, type Api } from "@foxytail/sdk";

const receiverRetryMillis = 5000;
const receiverRefreshMillis = 5000;

function wait(millis: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, millis));
}

export function receiveRemoteCommands(
  api: Api,
  name: string,
  handle: (command: RemoteCommand) => Promise<void>,
  fail: (error: unknown) => void,
) {
  let active = true;
  void (async () => {
    while (active) {
      let commands: RemoteCommand[];
      try {
        ({ commands } = await remote_receive(api, { name }));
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

export function watchRemoteReceivers(
  api: Api,
  update: (receivers: RemoteReceiver[]) => void,
  fail: (error: unknown) => void,
) {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async () => {
    try {
      const receivers = await remote_receivers(api);
      if (active) update(receivers);
    } catch (error) {
      if (active) fail(error);
    }
    if (active) timer = setTimeout(() => void refresh(), receiverRefreshMillis);
  };
  void refresh();
  return () => {
    active = false;
    clearTimeout(timer);
  };
}
