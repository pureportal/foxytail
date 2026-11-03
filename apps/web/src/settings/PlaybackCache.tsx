import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";

type CacheStatus = components["schemas"]["CacheStatus"];
type CachePolicy = components["schemas"]["CachePolicy"];
const gibibyte = 1024 ** 3;

export function PlaybackCacheSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [status, setStatus] = useState<CacheStatus | null>(null);
  const [limit, setLimit] = useState("");
  const [reserve, setReserve] = useState("");
  const [retention, setRetention] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  function apply(status: CacheStatus) {
    setStatus(status);
    setLimit(String(status.policy.max_bytes / gibibyte));
    setReserve(String(status.policy.min_free_bytes / gibibyte));
    setRetention(String(status.policy.retention_seconds / 3600));
  }
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      const status = await api.request<CacheStatus>("/api/v1/server/playback-cache");
      if (!disposed) apply(status);
    });
    return () => {
      disposed = true;
    };
  }, [api, run]);
  const maxBytes = Math.round(Number(limit) * gibibyte);
  const minFreeBytes = Math.round(Number(reserve) * gibibyte);
  const retentionSeconds = Math.round(Number(retention) * 3600);
  const dirty = Boolean(
    status &&
    (maxBytes !== status.policy.max_bytes ||
      minFreeBytes !== status.policy.min_free_bytes ||
      retentionSeconds !== status.policy.retention_seconds),
  );
  return (
    <section className="settings-section">
      <h2>Playback cache</h2>
      {status && (
        <>
          <dl>
            <dt>Used</dt>
            <dd>{(status.used_bytes / gibibyte).toFixed(2)} GiB</dd>
            <dt>Reserved</dt>
            <dd>{(status.reserved_bytes / gibibyte).toFixed(2)} GiB</dd>
            <dt>Disk free</dt>
            <dd>{(status.free_bytes / gibibyte).toFixed(1)} GiB</dd>
          </dl>
          <form
            data-unsaved={dirty || undefined}
            aria-busy={busy}
            onChange={() => setSaved(false)}
            onSubmit={(event) => {
              event.preventDefault();
              if (busy || !dirty) return;
              setBusy(true);
              void run(async () => {
                try {
                  const policy = await api.request<CachePolicy>(
                    "/api/v1/server/playback-cache",
                    "PUT",
                    {
                      max_bytes: maxBytes,
                      min_free_bytes: minFreeBytes,
                      retention_seconds: retentionSeconds,
                      revision: status.policy.revision,
                    },
                  );
                  apply({ ...status, policy });
                  setSaved(true);
                } finally {
                  setBusy(false);
                }
              });
            }}
          >
            <div className="row">
              <label>
                Cache limit (GiB)
                <input
                  type="number"
                  min={1}
                  max={10240}
                  step="any"
                  required
                  value={limit}
                  disabled={busy}
                  onChange={(event) => setLimit(event.target.value)}
                />
              </label>
              <label>
                Free-space reserve (GiB)
                <input
                  type="number"
                  min={0}
                  max={10240}
                  step="any"
                  required
                  value={reserve}
                  disabled={busy}
                  onChange={(event) => setReserve(event.target.value)}
                />
              </label>
              <label>
                Retention (hours)
                <input
                  type="number"
                  min={1 / 60}
                  max={720}
                  step="any"
                  required
                  value={retention}
                  disabled={busy}
                  onChange={(event) => setRetention(event.target.value)}
                />
              </label>
            </div>
            <div className="row">
              <button className="primary" disabled={!dirty || busy}>
                Save cache settings
              </button>
              {dirty && (
                <button type="button" disabled={busy} onClick={() => apply(status)}>
                  Discard changes
                </button>
              )}
              {saved && <span role="status">Saved</span>}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
