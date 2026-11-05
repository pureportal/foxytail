import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { Spinner } from "../Spinner";

export function DownloaderAccess({
  api,
  id,
  run,
}: {
  api: Api;
  id: string;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [key, setKey] = useState("");
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const value = await api.request<{ key: string }>(
          `/api/v1/integrations/${id}/submission-key`,
        );
        if (active) setKey(value.key);
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, id, run, attempt]);
  if (loading) return <Spinner label="Loading submission access" />;
  if (!key) return <button onClick={() => setAttempt((value) => value + 1)}>Retry</button>;
  return (
    <div className="native-download-access">
      <label>
        Address
        <input
          readOnly
          value={`${window.location.origin}/sabnzbd/${id}`}
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <label>
        Submission key
        <input
          readOnly
          type={visible ? "text" : "password"}
          value={key}
          autoComplete="off"
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <div className="actions">
        <button type="button" aria-pressed={visible} onClick={() => setVisible((value) => !value)}>
          {visible ? "Hide key" : "Show key"}
        </button>
        {navigator.clipboard && (
          <button
            type="button"
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(key);
                setCopied(true);
              })
            }
          >
            {copied ? "Copied" : "Copy key"}
          </button>
        )}
      </div>
      <p>This key can submit downloads, but cannot read or manage the queue.</p>
    </div>
  );
}
