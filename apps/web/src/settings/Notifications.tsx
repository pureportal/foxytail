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
  return notificationChoicesFor(identity).map(([choice, label]) => (
    <label key={choice} className="playback-settings-toggle">
      <input
        type="checkbox"
        checked={choices?.[choice] ?? false}
        disabled={!choices}
        onChange={(event) =>
          choices && change(choices, { ...choices, [choice]: event.target.checked })
        }
      />
      {label}
    </label>
  ));
}

function BrowserNotifications({ api, identity, run }: { api: Api; identity: Identity; run: Run }) {
  const [state, setState] = useState<BrowserPushState>(() => browserPushState(identity.accountId));
  const [busy, setBusy] = useState(false);
  return (
    <section className="settings-section">
      <h2>This browser</h2>
      <label className="playback-settings-toggle">
        <input
          type="checkbox"
          checked={state === "on"}
          disabled={busy || state === "blocked"}
          onChange={(event) => {
            const enable = event.target.checked;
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
        Show notifications
      </label>
      <p className="reserved-line">
        {state === "blocked" && "Allow notifications for this site in your browser’s settings."}
      </p>
    </section>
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
    <>
      <section className="settings-section">
        <h2>Notify me about</h2>
        <Choices api={api} identity={identity} run={run} />
      </section>
      {browserPushSupported() && <BrowserNotifications api={api} identity={identity} run={run} />}
      {identity.admin && <GooglePushSettings api={api} run={run} />}
    </>
  );
}
