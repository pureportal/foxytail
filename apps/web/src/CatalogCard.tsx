import { useId, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { isBookKind, itemTitle, titleTargetLabels, type TitleTarget } from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import { Icon, type IconName } from "./Icon";
import { notify } from "./Toasts";
import { MoreButton, useContextMenu, type MenuAction } from "./ContextMenu";
import { useOffline } from "./offline/OfflineContext";
import "./catalog-card.css";

const titleIcons: Record<TitleTarget["type"], IconName> = {
  series: "series",
  movie: "movies",
  release: "music",
  book: "book",
};

export function CatalogCard({
  api,
  item,
  admin,
  grouped,
  onPlay,
  onOpen,
  onEdit,
  onChanged,
  run,
  manage,
}: {
  api: Api;
  item: Item;
  admin: boolean;
  grouped: boolean;
  onPlay: () => void;
  onOpen: (target: TitleTarget) => void;
  onEdit: () => void;
  onChanged: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  manage: (page: string) => void;
}) {
  const title = useId();
  const offline = useOffline();
  const target = itemTitle(item);
  const collection = grouped && (target?.type === "series" || target?.type === "release");
  const titleOnly = collection || target?.type === "book";
  const saved = offline?.owner && offline.library.entry(offline.owner, item.id) !== undefined;
  const downloadable =
    !titleOnly && !item.protected && item.available !== false && offline?.owner && offline.api;
  const displayTitle = grouped && item.parent_title ? item.parent_title : item.title;
  const [pending, setPending] = useState<{ kind: "favorite" | "watched"; value: boolean } | null>(
    null,
  );
  const unavailable = !collection && item.available === false;
  const inert = !target && unavailable;
  const favorite = pending?.kind === "favorite" ? pending.value : item.favorite === true;
  const watched = pending?.kind === "watched" ? pending.value : item.watched === true;
  const completion = item.kind === "music" ? "Played" : "Watched";
  const year = typeof item.metadata.year === "number" ? item.metadata.year : null;
  const genre = Array.isArray(item.metadata.genres)
    ? item.metadata.genres.find((value) => typeof value === "string")
    : null;
  async function change(kind: "favorite" | "watched", value: boolean) {
    if (pending !== null) return;
    setPending({ kind, value });
    try {
      await run(async () => {
        if (kind === "favorite") {
          await api.request(`/api/v1/items/${item.id}/favorite`, value ? "PUT" : "DELETE");
        } else {
          await api.request(`/api/v1/items/${item.id}/watched`, "PUT", { watched: value });
        }
        await onChanged();
      });
    } finally {
      setPending(null);
    }
  }
  const context = useContextMenu(`${displayTitle} actions`, (): MenuAction[] => [
    ...(titleOnly
      ? []
      : ([
          {
            label: item.position && !watched ? "Resume" : "Play",
            icon: "play",
            disabled: item.available === false,
            onSelect: onPlay,
          },
        ] satisfies MenuAction[])),
    ...(target
      ? ([
          {
            label: titleTargetLabels[target.type],
            icon: titleIcons[target.type],
            onSelect: () => onOpen(target),
          },
        ] satisfies MenuAction[])
      : []),
    ...(titleOnly
      ? []
      : ([
          {
            label: favorite ? "Remove from favorites" : "Add to favorites",
            icon: "favorite",
            onSelect: () => void change("favorite", !favorite),
          },
          {
            label: watched
              ? `Mark as not ${completion.toLowerCase()}`
              : `Mark as ${completion.toLowerCase()}`,
            icon: "check",
            onSelect: () => void change("watched", !watched),
          },
          ...(downloadable
            ? [
                saved
                  ? ({ label: "Show in Offline", icon: "offline", onSelect: offline.open } as const)
                  : ({
                      label: "Download",
                      icon: "offline",
                      onSelect: () =>
                        void offline.run(() =>
                          offline.library.add(offline.api!, offline.owner!, [item.id]),
                        ),
                    } as const),
              ]
            : []),
        ] satisfies MenuAction[])),
    ...(admin
      ? ([
          "separator",
          { label: "Edit metadata", icon: "edit", onSelect: onEdit },
          {
            label: "Scan library",
            icon: "refresh",
            onSelect: () =>
              void run(async () => {
                await api.request(`/api/v1/libraries/${item.library_id}/scan`, "POST");
                notify("Library scan started");
              }),
          },
          { label: "Library settings", icon: "library", onSelect: () => manage("libraries") },
        ] satisfies MenuAction[])
      : []),
  ]);
  return (
    <article className="catalog-card" aria-labelledby={title} data-item-id={item.id}>
      <div className="catalog-card-art" data-square={item.kind === "music" || undefined}>
        <button
          className="catalog-card-play"
          aria-describedby={title}
          aria-disabled={inert || undefined}
          aria-haspopup={target || inert ? undefined : "menu"}
          data-unavailable={unavailable || undefined}
          onClick={
            target
              ? () => onOpen(target)
              : inert
                ? undefined
                : (event) => context.openFrom(event.currentTarget)
          }
          {...context.triggerProps}
        >
          <span className="catalog-card-missing" aria-hidden="true">
            <Icon
              name={
                isBookKind(item.kind)
                  ? "book"
                  : item.kind === "music"
                    ? "music"
                    : ["series", "anime"].includes(item.kind)
                      ? "series"
                      : "movies"
              }
            />
          </span>
          {item.artwork && (
            <ArtworkImage api={api} artwork={item.artwork} square={item.kind === "music"} />
          )}
          <span className="catalog-card-play-label">
            {unavailable ? (
              "Not on disk"
            ) : (
              <>
                <Icon name={target ? titleIcons[target.type] : "ellipsis"} />
                {target ? titleTargetLabels[target.type] : "Actions"}
              </>
            )}
          </span>
        </button>
        <MoreButton label={`More for ${displayTitle}`} onOpen={context.openFrom} />
        {!titleOnly && (
          <div className="catalog-card-actions">
            <button
              className="catalog-card-favorite"
              aria-disabled={pending !== null}
              data-selected={favorite || undefined}
              aria-pressed={favorite}
              aria-label={`${favorite ? "Remove" : "Add"} ${item.title} ${favorite ? "from" : "to"} favorites`}
              onClick={() => void change("favorite", !favorite)}
            >
              <Icon name="favorite" filled={favorite} />
            </button>
            <label className="catalog-card-watched" title={completion}>
              <input
                type="checkbox"
                checked={watched}
                aria-disabled={pending !== null}
                aria-label={`${item.title} ${completion.toLowerCase()}`}
                onChange={(event) => void change("watched", event.target.checked)}
              />
              <Icon name="check" />
            </label>
            {admin && (
              <button
                className="catalog-card-editor"
                aria-label="Edit metadata"
                aria-describedby={title}
                onClick={onEdit}
              >
                <Icon name="edit" />
              </button>
            )}
          </div>
        )}
        {!titleOnly && Boolean(item.position) && (
          <progress
            aria-label={`${item.title} playback progress`}
            value={item.position ?? 0}
            max={item.duration || 1}
          />
        )}
      </div>
      <div className="catalog-card-content">
        <h2 id={title}>{displayTitle}</h2>
        {(year || genre) && (
          <p className="catalog-card-meta">{[year, genre].filter(Boolean).join(" · ")}</p>
        )}
      </div>
      {context.menu}
    </article>
  );
}
