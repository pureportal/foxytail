import { useEffect, useState } from "react";
import {
  refresh_all_artwork,
  get_artwork_refresh,
  update_artwork_refresh,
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
      const loaded = await get_artwork_refresh(api);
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
  const known = artworkRefreshIntervals.some(([days]) => days === status.policy.intervalDays);
  return (
    <section className="settings-section" aria-labelledby="artwork-refresh">
      <div className="settings-heading">
        <h3 id="artwork-refresh">Artwork updates</h3>
        <button
          type="button"
          className="button-with-icon"
          disabled={busy || status.refreshing === 0}
          onClick={() => work(() => refresh_all_artwork(api))}
        >
          <Icon name="refresh" />
          Update now
        </button>
      </div>
      <dl className="settings-facts">
        <div>
          <dt>From providers</dt>
          <dd>{status.refreshing.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Due for update</dt>
          <dd>{status.due.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Chosen by hand</dt>
          <dd>{status.kept.toLocaleString()}</dd>
        </div>
      </dl>
      <label className="settings-field">
        Update provider artwork
        <select
          value={status.policy.intervalDays}
          disabled={busy}
          onChange={(event) =>
            work(() =>
              update_artwork_refresh(api, {
                intervalDays: Number(event.target.value),
                revision: status.policy.revision,
              }),
            )
          }
        >
          {!known && (
            <option value={status.policy.intervalDays}>
              Every {status.policy.intervalDays} days
            </option>
          )}
          {artworkRefreshIntervals.map(([days, label]) => (
            <option key={days} value={days}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
