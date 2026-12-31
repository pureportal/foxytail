import { useEffect, useState } from "react";
import { get_notification_choices, update_notification_choices, type Api } from "@foxytail/sdk";
import type { Identity, NotificationChoices } from "@foxytail/contracts";
import { notificationChoicesFor } from "@foxytail/features";
import {
  browserPushState,
  browserPushSupported,
  disableBrowserPush,
  enableBrowserPush,
  type BrowserPushState,
} from "../notifications/browserPush";
import { GooglePushSettings } from "./GooglePush";
import { SwitchRow } from "./SwitchRow";

type Run = (work: () => Promise<void>) => Promise<void>;

function Choices({ api, identity, run }: { api: Api; identity: Identity; run: Run }) {
  const [choices, setChoices] = useState<NotificationChoices | null>(null);
  useEffect(() => {
    let current = true;
    void run(async () => {
      const loaded = await get_notification_choices(api);
      if (current) setChoices(loaded);
    });
    return () => {
      current = false;
    };
  }, [api, run]);
  const change = (previous: NotificationChoices, next: NotificationChoices) => {
    setChoices(next);
    void run(async () => {
      try {
        setChoices(await update_notification_choices(api, next));
      } catch (error) {
        setChoices(previous);
        throw error;
      }
    });
  };
  return (
    <div className="setting-rows">
      {notificationChoicesFor(identity).map(([choice, label]) => (
        <SwitchRow
          key={choice}
          label={label}
          checked={choices?.[choice] ?? false}
          disabled={!choices}
          onChange={(enabled) => choices && change(choices, { ...choices, [choice]: enabled })}
        />
      ))}
    </div>
  );
}

function BrowserNotifications({ api, identity, run }: { api: Api; identity: Identity; run: Run }) {
  const [state, setState] = useState<BrowserPushState>(() => browserPushState(identity.accountId));
  const [busy, setBusy] = useState(false);
  return (
    <div className="setting-rows">
      <SwitchRow
        label="Show notifications in this browser"
        detail={
          state === "blocked" && "Allow notifications for this site in your browser’s settings."
        }
        checked={state === "on"}
        disabled={busy || state === "blocked"}
        onChange={(enable) => {
          setBusy(true);
          void run(async () =>
            setState(
              enable
                ? await enableBrowserPush(api, identity.accountId)
                : await disableBrowserPush(api),
            ),
          ).finally(() => setBusy(false));
        }}
      />
    </div>
  );
}

export function NotificationSettings({
  api,
  identity,
  run,
}: {
  api: Api;
  identity: Identity;
  run: Run;
}) {
  return (
    <div className="settings-list">
      <Choices api={api} identity={identity} run={run} />
      {browserPushSupported() && <BrowserNotifications api={api} identity={identity} run={run} />}
      {identity.admin && <GooglePushSettings api={api} run={run} />}
    </div>
  );
}
