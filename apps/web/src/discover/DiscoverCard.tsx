import type { DiscoverItem } from "@foxytail/contracts";
import {
  discoverActions,
  discoverItemMeta,
  discoverItemState,
  isProviderDiscoverKind,
  type DiscoverActionKey,
  type DiscoverKind,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { MoreButton, useContextMenu, type MenuAction } from "../ContextMenu";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";
import { BookCover } from "../books/BookCover";

const stateLabels = {
  owned: "In library",
  attention: "Needs attention",
  requested: "Requested",
} as const;

export type DiscoverCardActions = {
  child: boolean;
  followed: ReadonlySet<string>;
  onAction: (key: DiscoverActionKey, item: DiscoverItem) => void;
};

export function discoverMenu(
  kind: DiscoverKind,
  item: DiscoverItem,
  viewer: Pick<DiscoverCardActions, "child" | "followed">,
  perform: (key: DiscoverActionKey) => void,
): MenuAction[] {
  return discoverActions(kind, item, viewer).map(({ key, label, icon }) => ({
    label,
    icon,
    onSelect: () => perform(key),
  }));
}

export function DiscoverPlaceholder({ kind, item }: { kind: DiscoverKind; item: DiscoverItem }) {
  if (kind === "books") return <BookCover title={item.title} authors={item.creators} />;
  return <Icon name={kind === "music" ? "music" : item.entity === "movie" ? "movies" : "series"} />;
}

export function DiscoverCard({
  api,
  kind,
  item,
  child,
  followed,
  onOpen,
  onAction,
}: DiscoverCardActions & {
  api: Api;
  kind: DiscoverKind;
  item: DiscoverItem;
  onOpen: () => void;
}) {
  const state = discoverItemState(item);
  const provider = isProviderDiscoverKind(kind);
  const context = useContextMenu(`${item.title} actions`, () =>
    discoverMenu(kind, item, { child, followed }, (key) => onAction(key, item)),
  );
  const label = [
    item.title,
    provider ? item.creators[0] : (item.year ?? "TBA"),
    !provider && item.rating ? `rated ${item.rating.toFixed(1)} of 10` : null,
    state && stateLabels[state],
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <li
      className="discover-card"
      data-discover-id={`${item.entity}:${item.id}`}
      data-shape={kind === "music" ? "square" : undefined}
    >
      <button type="button" aria-label={label} onClick={onOpen} {...context.triggerProps}>
        <span className="discover-card-art">
          <span className="discover-card-missing" aria-hidden="true">
            <DiscoverPlaceholder kind={kind} item={item} />
          </span>
          <DiscoverImageView api={api} file={item.poster} size="w342" />
          {state && (
            <span className="discover-card-state" data-state={state}>
              {state === "owned" && <Icon name="check" />}
              {stateLabels[state]}
            </span>
          )}
        </span>
        <span className="discover-card-title" title={item.title}>
          {item.title}
        </span>
        <span className="discover-card-meta">{discoverItemMeta(item, kind)}</span>
      </button>
      <MoreButton label={`More for ${item.title}`} onOpen={context.openFrom} />
      {context.menu}
    </li>
  );
}
