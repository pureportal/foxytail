import { useEffect, useState } from "react";
import {
  artwork_refresh_all,
  artwork_refresh_status,
  artwork_refresh_update,
  type Api,
} from "@foxytail/sdk";
import { artworkRefreshIntervals, type ArtworkRefreshStatus } from "@foxytail/features";
import { Icon } from "../Icon";

export function ArtworkRefreshSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [status, setStatus] = useState<ArtworkRefreshStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const loaded = await artwork_refresh_status(api);
      if (active) setStatus(loaded);
    });
    return () => {
      active = false;
    };
  }, [api, run]);
  const work = (task: () => Promise<ArtworkRefreshStatus>) =>
    void run(async () => {
      setBusy(true);
      try {
        setStatus(await task());
      } finally {
        setBusy(false);
      }
    });
  if (!status) return null;
  const known = artworkRefreshIntervals.some(([days]) => days === status.policy.interval_days);
  return (
    <section className="settings-section" aria-labelledby="artwork-refresh">
      <h2 id="artwork-refresh">Artwork updates</h2>
      <dl>
        <dt>From providers</dt>
        <dd>{status.refreshing}</dd>
        <dt>Due for update</dt>
        <dd>{status.due}</dd>
        <dt>Chosen by hand</dt>
        <dd>{status.kept}</dd>
      </dl>
      <div className="row">
        <label>
          Update provider artwork
          <select
            value={status.policy.interval_days}
            disabled={busy}
            onChange={(event) =>
              work(() =>
                artwork_refresh_update(api, {
                  interval_days: Number(event.target.value),
                  revision: status.policy.revision,
                }),
              )
            }
          >
            {!known && (
              <option value={status.policy.interval_days}>
                Every {status.policy.interval_days} days
              </option>
            )}
            {artworkRefreshIntervals.map(([days, label]) => (
              <option key={days} value={days}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button-with-icon"
          disabled={busy || status.refreshing === 0}
          onClick={() => work(() => artwork_refresh_all(api))}
        >
          <Icon name="refresh" />
          Update now
        </button>
      </div>
    </section>
  );
}
