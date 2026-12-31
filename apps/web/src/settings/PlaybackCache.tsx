import { useEffect, useState } from "react";
import { get_playback_cache, update_playback_cache, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import {
  gibibytes,
  playbackCacheChanged,
  playbackCacheDraft,
  playbackCacheInput,
} from "@foxytail/features";
import { DraftStatus } from "../DraftStatus";
import { SectionSpinner } from "../Spinner";

type CacheStatus = components["schemas"]["CacheStatus"];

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
      const status = await get_playback_cache(api);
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
      <h3>Playback cache</h3>
      {!status ? (
        <SectionSpinner label="Loading playback cache" />
      ) : (
        <>
          <dl className="settings-facts">
            <div>
              <dt>Used</dt>
              <dd>{gibibytes(status.usedBytes, 2)}</dd>
            </div>
            <div>
              <dt>Reserved</dt>
              <dd>{gibibytes(status.reservedBytes, 2)}</dd>
            </div>
            <div>
              <dt>Disk free</dt>
              <dd>{gibibytes(status.freeBytes, 1)}</dd>
            </div>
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
                  const policy = await update_playback_cache(
                    api,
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
            <div className="settings-fields">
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
            <div className="form-actions">
              <button className="primary" disabled={!dirty || busy}>
                Save
              </button>
              <DraftStatus
                dirty={dirty}
                saved={saved}
                busy={busy}
                onDiscard={() => apply(status)}
              />
            </div>
          </form>
        </>
      )}
    </section>
  );
}
