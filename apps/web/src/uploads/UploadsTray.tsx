import {
  formatBytes,
  message,
  uploadProgress,
  uploadRemaining,
  type UploadEntry,
  type UploadQueue,
} from "@foxytail/features";
import { useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../Icon";
import { notify } from "../Toasts";

function duration(seconds: number) {
  if (seconds < 60) return "under a minute left";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min left`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

function status(entry: UploadEntry) {
  switch (entry.state) {
    case "sending": {
      const remaining = uploadRemaining(entry);
      return [
        `${Math.floor(uploadProgress(entry) * 100)}%`,
        entry.rate > 0 ? `${formatBytes(entry.rate)}/s` : null,
        remaining === null ? null : duration(remaining),
        entry.error === "connection_retrying" ? message(entry.error) : null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "waiting":
      return "Waiting";
    case "paused":
      return entry.attached
        ? message(entry.error ?? "connection_lost")
        : "Choose the file again to resume";
    case "queued":
    case "importing":
      return "Adding to the library…";
    case "imported":
      return "Added";
    default:
      return entry.error ? message(entry.error) : "Stopped";
  }
}

function EpisodeAnswer({ queue, entry }: { queue: UploadQueue; entry: UploadEntry }) {
  return (
    <form
      className="upload-episode"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void queue
          .answer(entry.id, Number(data.get("season")), Number(data.get("episode")))
          .catch((error) => notify(message(error)));
      }}
    >
      <label>
        Season
        <input name="season" type="number" min={0} max={10000} required defaultValue={1} />
      </label>
      <label>
        Episode
        <input name="episode" type="number" min={1} max={100000} required />
      </label>
      <button className="primary">Add</button>
    </form>
  );
}

function UploadRow({ queue, entry }: { queue: UploadQueue; entry: UploadEntry }) {
  const picker = useRef<HTMLInputElement>(null);
  const finished = entry.state === "imported";
  const cancellable = ["sending", "waiting", "paused", "needs_attention", "failed"].includes(
    entry.state,
  );
  return (
    <li className="upload-row" data-state={entry.state}>
      <div className="upload-row-title">
        <strong>{entry.title}</strong>
        {entry.title !== entry.name && <span>{entry.name}</span>}
      </div>
      {!finished && (
        <progress max={1} value={uploadProgress(entry)} aria-label={`${entry.name} progress`} />
      )}
      <p className="upload-row-status" role="status">
        {status(entry)}
      </p>
      {entry.state === "needs_attention" && entry.error === "episode_required" && (
        <EpisodeAnswer queue={queue} entry={entry} />
      )}
      <div className="upload-row-actions">
        {entry.state === "paused" && !entry.attached && (
          <>
            <input
              ref={picker}
              type="file"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file && !queue.attach(entry.id, file))
                  notify(`Choose ${entry.name} to resume.`);
                event.target.value = "";
              }}
            />
            <button type="button" onClick={() => picker.current?.click()}>
              Resume
            </button>
          </>
        )}
        {entry.attached && ["paused", "failed"].includes(entry.state) && (
          <button type="button" onClick={() => queue.retry(entry.id)}>
            Resume
          </button>
        )}
        {cancellable && (
          <button
            type="button"
            className="icon-button"
            aria-label={`Cancel ${entry.name}`}
            onClick={() => void queue.cancel(entry.id).catch((error) => notify(message(error)))}
          >
            <Icon name="close" />
          </button>
        )}
        {finished && (
          <button
            type="button"
            className="icon-button"
            aria-label={`Dismiss ${entry.name}`}
            onClick={() => queue.dismiss(entry.id)}
          >
            <Icon name="check" />
          </button>
        )}
      </div>
    </li>
  );
}

export function UploadsTray({ queue }: { queue: UploadQueue }) {
  const entries = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [open, setOpen] = useState(true);
  if (!entries.length) return null;
  const active = entries.filter((entry) => entry.state !== "imported").length;
  return (
    <aside className="uploads-tray" aria-label="Uploads">
      <button
        type="button"
        className="uploads-tray-toggle button-with-icon"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="upload" />
        {active ? `Uploads (${active})` : "Uploads"}
      </button>
      {open && (
        <ul className="upload-rows">
          {entries.map((entry) => (
            <UploadRow key={entry.id} queue={queue} entry={entry} />
          ))}
        </ul>
      )}
    </aside>
  );
}
