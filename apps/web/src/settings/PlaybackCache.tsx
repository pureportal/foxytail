import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import {
  gibibytes,
  playbackCacheChanged,
  playbackCacheDraft,
  playbackCacheInput,
} from "@foxytail/features";

type CacheStatus = components["schemas"]["CacheStatus"];
type CachePolicy = components["schemas"]["CachePolicy"];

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
    const draft = playbackCacheDraft(status.policy);
    setStatus(status);
    setLimit(draft.limit);
    setReserve(draft.reserve);
    setRetention(draft.retention);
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
  const draft = { limit, reserve, retention };
  const dirty = Boolean(status && playbackCacheChanged(draft, status.policy));
  return (
    <section className="settings-section">
      <h2>Playback cache</h2>
      {status && (
        <>
          <dl>
            <dt>Used</dt>
            <dd>{gibibytes(status.used_bytes, 2)}</dd>
            <dt>Reserved</dt>
            <dd>{gibibytes(status.reserved_bytes, 2)}</dd>
            <dt>Disk free</dt>
            <dd>{gibibytes(status.free_bytes, 1)}</dd>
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
                    playbackCacheInput(draft, status.policy),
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
