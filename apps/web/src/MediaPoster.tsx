import type { ReactNode } from "react";
import type { ArtworkRef } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import {
  ratingBadge,
  ratingGroupLabels,
  ratingSourceLabel,
  type RatingGroup,
  type TitleRating,
} from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import { useTheme } from "./theme/ThemeProvider";
import { Icon, type IconName } from "./Icon";
import { MoreButton, useContextMenu, type MenuAction } from "./ContextMenu";
import "./media-catalog.css";

export function MediaPoster({
  api,
  id,
  title,
  label = title,
  artwork,
  icon = "movies",
  square = false,
  watched = false,
  progress,
  unavailable = false,
  selected,
  ratings,
  fallback,
  children,
  disabled,
  onOpen,
  actions,
}: {
  api: Api;
  id: string;
  title: string;
  label?: string;
  artwork?: ArtworkRef | null;
  icon?: IconName;
  square?: boolean;
  watched?: boolean;
  progress?: number;
  unavailable?: boolean;
  selected?: boolean;
  ratings?: readonly TitleRating[];
  fallback?: ReactNode;
  children?: ReactNode;
  disabled: boolean;
  onOpen: () => void;
  actions?: () => MenuAction[];
}) {
  const context = useContextMenu(`${title} actions`, actions ?? (() => []));
  const choice = useTheme().theme.layout.rating;
  const badge = ratings && choice !== "off" ? ratingBadge(ratings, choice) : null;
  const ratingName = ratingGroupLabels[choice as RatingGroup] ?? ratingSourceLabel(choice);
  return (
    <li
      className="media-poster"
      data-media-id={id}
      data-square={square || undefined}
      data-unavailable={unavailable || undefined}
    >
      <button
        className="media-poster-button"
        aria-label={badge ? `${label}, ${ratingName} ${badge}` : label}
        aria-pressed={selected}
        disabled={disabled}
        onClick={onOpen}
        {...(actions ? context.triggerProps : {})}
      >
        <span className="media-poster-art">
          <span className="media-poster-missing" aria-hidden="true">
            {fallback ?? <Icon name={icon} />}
          </span>
          {artwork && <ArtworkImage api={api} artwork={artwork} square={square} />}
          {badge && (
            <span className="media-poster-rating" title={ratingName}>
              <Icon name="favorite" filled />
              {badge}
            </span>
          )}
          {selected !== undefined && (
            <span className="media-poster-selection" data-selected={selected || undefined}>
              <Icon name={selected ? "check" : "plus"} />
            </span>
          )}
          {watched && (
            <span className="media-poster-watched" title="Watched">
              <Icon name="check" />
            </span>
          )}
          {!watched && progress !== undefined && progress > 0 && (
            <span className="media-poster-progress" aria-hidden="true">
              <span style={{ inlineSize: `${Math.min(100, Math.max(4, progress * 100))}%` }} />
            </span>
          )}
        </span>
        <span className="media-poster-title" title={title}>
          {title}
        </span>
      </button>
      {actions && <MoreButton label={`More for ${title}`} onOpen={context.openFrom} />}
      {children && <div className="media-poster-meta">{children}</div>}
      {context.menu}
    </li>
  );
}
