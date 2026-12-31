import { useEffect, useState } from "react";
import {
  update_youtube_setup,
  delete_youtube_setup,
  get_youtube_setup,
  type Api,
} from "@foxytail/sdk";
import type { YoutubeSetup } from "@foxytail/contracts";
import { youtubeConsoleLinks } from "@foxytail/features";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";
import { PageSpinner } from "../Spinner";
import "./setting-row.css";
import "./youtube-setup.css";

function CredentialsForm({ api, onSaved }: { api: Api; onSaved: (setup: YoutubeSetup) => void }) {
  return (
    <ActionForm
      label="Connect"
      success="Connected."
      action={async (data) =>
        onSaved(
          await update_youtube_setup(api, {
            clientId: String(data.get("client_id") ?? ""),
            clientSecret: String(data.get("client_secret") ?? ""),
          }),
        )
      }
    >
      <label className="full-width">
        Client ID
        <input
          name="client_id"
          required
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          placeholder="1234567890-abc.apps.googleusercontent.com"
        />
      </label>
      <label className="full-width">
        Client secret
        <input
          name="client_secret"
          type="password"
          required
          autoComplete="off"
          spellCheck={false}
          maxLength={256}
        />
      </label>
    </ActionForm>
  );
}

export function YoutubeSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const [setup, setSetup] = useState<YoutubeSetup | null>(null);
  const [replacing, setReplacing] = useState(false);
  useEffect(() => {
    void run(async () => setSetup(await get_youtube_setup(api)));
  }, [api, run]);
  if (!setup) return <PageSpinner label="Loading YouTube settings" />;
  const saved = (next: YoutubeSetup) => {
    setSetup(next);
    setReplacing(false);
  };
  if (setup.configured && !replacing)
    return (
      <div className="setting-rows">
        <div className="setting-row">
          <div className="setting-row-text">
            <strong>Google credentials</strong>
            <span>{setup.clientId}</span>
          </div>
          <div className="setting-row-control">
            <button type="button" onClick={() => setReplacing(true)}>
              Replace credentials
            </button>
            <button
              type="button"
              onClick={() =>
                void run(async () => {
                  if (!(await confirm("Everyone is signed out of YouTube.", "Remove YouTube")))
                    return;
                  await delete_youtube_setup(api);
                  setSetup(await get_youtube_setup(api));
                })
              }
            >
              Remove
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <section className="settings-section">
      <div className="settings-heading">
        <h3>Google credentials</h3>
        {replacing && (
          <button type="button" onClick={() => setReplacing(false)}>
            Cancel
          </button>
        )}
      </div>
      <ol className="youtube-setup-steps">
        <li>
          <a href={youtubeConsoleLinks.api} target="_blank" rel="noreferrer noopener">
            Enable the YouTube Data API v3
          </a>{" "}
          in a Google Cloud project.
        </li>
        <li>
          <a href={youtubeConsoleLinks.audience} target="_blank" rel="noreferrer noopener">
            Set the audience to External and publish the app
          </a>{" "}
          so sign-ins do not expire after 7 days.
        </li>
        <li>
          <a href={youtubeConsoleLinks.client} target="_blank" rel="noreferrer noopener">
            Create an OAuth client
          </a>{" "}
          of type “TVs and Limited Input devices”.
        </li>
      </ol>
      <CredentialsForm api={api} onSaved={saved} />
    </section>
  );
}
