import { useState } from "react";
import {
  formatBytes,
  offlineEntryDetail,
  offlineEntryLabel,
  offlineError,
  offlineGroups,
  offlineStateLabels,
  offlineTransfer,
  type OfflineEntry,
  type OfflineGroup,
  type OfflineLibrary,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { useContextMenu, type MenuAction } from "../ContextMenu";
import { Icon, type IconName } from "../Icon";
import { Modal } from "../Modal";
import { useConfirm } from "../Confirmation";
import { ErrorNotice } from "../ErrorNotice";
import { useOfflineSnapshot } from "./OfflineContext";
import { OfflineSettingsFields } from "./OfflineSettingsFields";
import { useDeviceSettings } from "../deviceSettings";
import "./offline.css";

const groupIcons: Record<OfflineGroup["kind"], IconName> = {
  movie: "movies",
  series: "series",
  music: "music",
  video: "movies",
};

const transferring = new Set(["preparing", "waiting", "downloading"]);

function entryStatus(entry: OfflineEntry) {
  if (entry.outdated) return "Update available";
  if (entry.state === "failed") return offlineError(entry.error) ?? offlineStateLabels.failed;
  if (entry.state === "preparing")
    return `Preparing ${Math.round((entry.preparation ?? 0) * 100)}%`;
  if (entry.state === "downloading") {
    const total = formatBytes(entry.size);
    return `${formatBytes(entry.received) ?? "0 MB"}${total ? ` of ${total}` : ""}`;
  }
  if (entry.state === "ready") {
    const size = formatBytes(entry.size);
    if (entry.progress?.watched) return size ? `Watched · ${size}` : "Watched";
    return size ?? offlineStateLabels.ready;
  }
  return offlineStateLabels[entry.state];
}

function groupDetail(group: OfflineGroup) {
  const count = group.entries.length;
  const unit =
    group.kind === "series"
      ? count === 1
        ? "episode"
        : "episodes"
      : group.kind === "music"
        ? count === 1
          ? "track"
          : "tracks"
        : null;
  return [
    unit ? `${count} ${unit}` : offlineEntryDetail(group.entries[0]!),
    formatBytes(group.size),
  ]
    .filter(Boolean)
    .join(" · ");
}

function Settings({
  library,
  wifiSetting,
  onClose,
  run,
}: {
  library: OfflineLibrary;
  wifiSetting: boolean;
  onClose: () => void;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const { settings } = useOfflineSnapshot(library);
  const sync = useDeviceSettings();
  return (
    <Modal title="Download settings" steady="compact" onClose={onClose}>
      <form className="offline-settings" onSubmit={(event) => event.preventDefault()}>
        <OfflineSettingsFields
          settings={settings}
          wifiSetting={wifiSetting}
          change={(next) =>
            void run(async () => {
              await library.updateSettings(next);
              await sync?.sync();
            })
          }
        />
      </form>
    </Modal>
  );
}

function Entry({
  entry,
  detail,
  api,
  owner,
  library,
  run,
  onPlay,
}: {
  entry: OfflineEntry;
  detail?: string | null;
  api: Api | null;
  owner: string;
  library: OfflineLibrary;
  run: (work: () => Promise<void>) => Promise<void>;
  onPlay: (entry: OfflineEntry) => void;
}) {
  const label = offlineEntryLabel(entry);
  const active = transferring.has(entry.state);
  const started = entry.progress && !entry.progress.watched && entry.progress.duration > 0;
  const status = entryStatus(entry);
  const pausable = active && entry.state !== "preparing";
  const retryable =
    api !== null && (entry.state === "paused" || entry.state === "failed" || entry.outdated);
  const retryLabel = entry.outdated ? "Update" : entry.state === "paused" ? "Resume" : "Retry";
  const pause = () => void run(() => library.pause(entry.item_id));
  const retry = () => void run(() => library.retry(api!, owner, entry.item_id));
  const remove = () => void run(() => library.remove(api, owner, [entry.item_id]));
  const context = useContextMenu(`${label} actions`, (): MenuAction[] => [
    {
      label: "Play",
      icon: "play",
      disabled: entry.state !== "ready",
      onSelect: () => onPlay(entry),
    },
    ...(pausable ? [{ label: "Pause download", icon: "pause" as const, onSelect: pause }] : []),
    ...(retryable
      ? [{ label: `${retryLabel} download`, icon: "refresh" as const, onSelect: retry }]
      : []),
    "separator",
    { label: "Delete download", icon: "trash", danger: true, onSelect: remove },
  ]);
  return (
    <div
      className="offline-entry"
      data-state={entry.state}
      data-outdated={entry.outdated || undefined}
      onContextMenu={context.triggerProps.onContextMenu}
    >
      <button
        type="button"
        className="offline-entry-play icon-button"
        aria-label={`Play ${label}`}
        disabled={entry.state !== "ready"}
        onClick={() => onPlay(entry)}
      >
        <Icon name="play" filled />
      </button>
      <span className="offline-entry-copy">
        <span className="offline-entry-title">{label}</span>
        <span
          className="offline-entry-status"
          role={entry.state === "failed" ? "alert" : undefined}
        >
          {detail ? `${detail} · ${status}` : status}
        </span>
        {active && (
          <progress
            className="offline-entry-progress"
            value={offlineTransfer(entry)}
            max={1}
            aria-label={`${label} download progress`}
          />
        )}
        {entry.state === "ready" && started && (
          <progress
            className="offline-entry-watched"
            value={entry.progress!.position}
            max={entry.progress!.duration}
            aria-label={`${label} watched progress`}
          />
        )}
      </span>
      <span className="offline-entry-actions">
        {pausable && (
          <button
            type="button"
            className="icon-button"
            aria-label={`Pause ${label}`}
            onClick={pause}
          >
            <Icon name="pause" />
          </button>
        )}
        {retryable && (
          <button
            type="button"
            className="icon-button"
            aria-label={`${retryLabel} ${label}`}
            onClick={retry}
          >
            <Icon name={entry.state === "paused" ? "play" : "refresh"} />
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={`Delete ${label}`}
          onClick={remove}
        >
          <Icon name="trash" />
        </button>
      </span>
      {context.menu}
    </div>
  );
}

function Artwork({ group }: { group: OfflineGroup }) {
  const artwork = group.entries.find((entry) => entry.artwork)?.artwork;
  return (
    <span className="offline-artwork" data-square={group.kind === "music" || undefined}>
      {artwork ? <img src={artwork} alt="" /> : <Icon name={groupIcons[group.kind]} />}
    </span>
  );
}

export function OfflineScreen({
  library,
  owner,
  api,
  syncError,
  wifiSetting,
  editableSettings,
  run,
  onPlay,
}: {
  library: OfflineLibrary;
  owner: string;
  api: Api | null;
  syncError: string;
  wifiSetting: boolean;
  editableSettings: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  onPlay: (entry: OfflineEntry, queue: OfflineEntry[]) => void;
}) {
  const snapshot = useOfflineSnapshot(library);
  const confirm = useConfirm();
  const [settings, setSettings] = useState(false);
  const entries = snapshot.entries.filter((entry) => entry.owner === owner);
  const groups = offlineGroups(entries);
  const watched = entries.filter((entry) => entry.progress?.watched);
  const { used, free } = snapshot.storage;
  const play = (group: OfflineGroup) => (entry: OfflineEntry) =>
    onPlay(
      entry,
      group.entries.filter((candidate) => candidate.state === "ready"),
    );
  return (
    <section
      className="offline-page"
      aria-labelledby="offline-heading"
      aria-busy={!snapshot.loaded}
    >
      <div className="page-heading">
        <h1 id="offline-heading">Offline</h1>
        {editableSettings && (
          <div className="actions">
            <button type="button" className="button-with-icon" onClick={() => setSettings(true)}>
              <Icon name="settings" />
              Download settings
            </button>
          </div>
        )}
      </div>
      {(snapshot.error || syncError) && <ErrorNotice message={snapshot.error || syncError} />}
      <div className="offline-storage">
        <span>
          <strong>{formatBytes(used) ?? "0 MB"}</strong> used
          {free !== null && <> · {formatBytes(free)} free</>}
        </span>
        {free !== null && (
          <meter value={used} min={0} max={used + free} aria-label="Storage used by downloads" />
        )}
      </div>
      {snapshot.loaded && !groups.length ? (
        <div className="empty-state">
          <Icon name="offline" />
          <h2>No downloads</h2>
          {api && <p>Download movies, episodes and albums to play them without a connection.</p>}
        </div>
      ) : (
        <ul className="offline-groups">
          {groups.map((group) => {
            const entryProps = { api, owner, library, run, onPlay: play(group) };
            if (group.entries.length === 1 && group.kind !== "music") {
              const entry = group.entries[0]!;
              return (
                <li key={group.key} className="offline-group" data-single>
                  <Artwork group={group} />
                  <Entry entry={entry} detail={offlineEntryDetail(entry)} {...entryProps} />
                </li>
              );
            }
            const next =
              group.entries.find((entry) => entry.state === "ready" && !entry.progress?.watched) ??
              group.entries.find((entry) => entry.state === "ready");
            return (
              <li key={group.key} className="offline-group" data-kind={group.kind}>
                <div className="offline-group-heading">
                  <Artwork group={group} />
                  <span className="offline-group-copy">
                    <h2>{group.title}</h2>
                    <span>{groupDetail(group)}</span>
                  </span>
                  <span className="actions">
                    {next && (
                      <button
                        type="button"
                        className="primary button-with-icon"
                        onClick={() => play(group)(next)}
                      >
                        <Icon name="play" filled />
                        {next.progress?.position && !next.progress.watched ? "Resume" : "Play"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Delete ${group.title}`}
                      onClick={() =>
                        void run(async () => {
                          if (
                            await confirm(
                              `${groupDetail(group)} will be removed from this device.`,
                              `Delete ${group.title}`,
                            )
                          )
                            await library.remove(
                              api,
                              owner,
                              group.entries.map((entry) => entry.item_id),
                            );
                        })
                      }
                    >
                      <Icon name="trash" />
                    </button>
                  </span>
                </div>
                <ol className="offline-entries">
                  {group.entries.map((entry) => (
                    <li key={entry.item_id}>
                      <Entry entry={entry} {...entryProps} />
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ul>
      )}
      {entries.length > 0 && (
        <div className="offline-footer actions">
          {watched.length > 0 && (
            <button
              type="button"
              onClick={() =>
                void run(() =>
                  library.remove(
                    api,
                    owner,
                    watched.map((entry) => entry.item_id),
                  ),
                )
              }
            >
              Delete watched
            </button>
          )}
          <button
            type="button"
            className="danger"
            onClick={() =>
              void run(async () => {
                if (
                  await confirm(
                    "Every downloaded title will be removed from this device.",
                    "Delete all downloads",
                  )
                )
                  await library.remove(
                    api,
                    owner,
                    entries.map((entry) => entry.item_id),
                  );
              })
            }
          >
            Delete all
          </button>
        </div>
      )}
      {settings && editableSettings && (
        <Settings
          library={library}
          wifiSetting={wifiSetting}
          run={run}
          onClose={() => setSettings(false)}
        />
      )}
    </section>
  );
}
