import { useEffect, useState } from "react";
import { youtube_configure, youtube_remove_setup, youtube_setup, type Api } from "@foxytail/sdk";
import type { YoutubeSetup } from "@foxytail/contracts";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";

const consoleLinks = {
  api: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
  audience: "https://console.cloud.google.com/auth/audience",
  client: "https://console.cloud.google.com/auth/clients/create",
};

function CredentialsForm({ api, onSaved }: { api: Api; onSaved: (setup: YoutubeSetup) => void }) {
  return (
    <ActionForm
      label="Connect"
      success="Connected."
      action={async (data) =>
        onSaved(
          await youtube_configure(api, {
            client_id: String(data.get("client_id") ?? ""),
            client_secret: String(data.get("client_secret") ?? ""),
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
    void run(async () => setSetup(await youtube_setup(api)));
  }, [api, run]);
  if (!setup) return null;
  const saved = (next: YoutubeSetup) => {
    setSetup(next);
    setReplacing(false);
  };
  return (
    <section className="settings-section">
      <h2>YouTube</h2>
      {setup.configured && !replacing ? (
        <>
          <p className="muted">{setup.client_id}</p>
          <div className="actions">
            <button type="button" onClick={() => setReplacing(true)}>
              Replace credentials
            </button>
            <button
              type="button"
              className="danger"
              onClick={() =>
                void run(async () => {
                  if (!(await confirm("Everyone is signed out of YouTube.", "Remove YouTube")))
                    return;
                  await youtube_remove_setup(api);
                  setSetup(await youtube_setup(api));
                })
              }
            >
              Remove
            </button>
          </div>
        </>
      ) : (
        <>
          <ol className="youtube-setup-steps">
            <li>
              <a href={consoleLinks.api} target="_blank" rel="noreferrer noopener">
                Enable the YouTube Data API v3
              </a>{" "}
              in a Google Cloud project.
            </li>
            <li>
              <a href={consoleLinks.audience} target="_blank" rel="noreferrer noopener">
                Set the audience to External and publish the app
              </a>{" "}
              so sign-ins do not expire after 7 days.
            </li>
            <li>
              <a href={consoleLinks.client} target="_blank" rel="noreferrer noopener">
                Create an OAuth client
              </a>{" "}
              of type “TVs and Limited Input devices”.
            </li>
          </ol>
          <CredentialsForm api={api} onSaved={saved} />
          {replacing && (
            <button type="button" onClick={() => setReplacing(false)}>
              Cancel
            </button>
          )}
        </>
      )}
    </section>
  );
}
