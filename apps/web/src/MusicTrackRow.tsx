import type { ReactNode } from "react";
import type { Item } from "@foxytail/contracts";
import { MoreButton, useContextMenu, type MenuAction } from "./ContextMenu";
import { Icon } from "./Icon";

export function MusicTrackRow({
  track,
  playing = false,
  disabled,
  actions,
  onPlay,
  onAlbum,
  children,
}: {
  track: Item;
  playing?: boolean;
  disabled: boolean;
  actions: () => MenuAction[];
  onPlay: () => void;
  onAlbum: (() => void) | null;
  children?: ReactNode;
}) {
  const album = typeof track.metadata.album === "string" ? track.metadata.album : null;
  const context = useContextMenu(`${track.title} actions`, actions);
  return (
    <li aria-current={playing || undefined} {...context.pressProps}>
      <div className="music-track-copy">
        <h2>{track.title}</h2>
        {typeof track.metadata.artist === "string" && <span>{track.metadata.artist}</span>}
        {album &&
          (onAlbum ? (
            <button type="button" className="link-button" onClick={onAlbum}>
              {album}
            </button>
          ) : (
            <span>{album}</span>
          ))}
      </div>
      <div className="actions">
        <button
          className="icon-button"
          aria-label={`Play ${track.title}`}
          disabled={disabled}
          onClick={onPlay}
        >
          <Icon name="play" filled />
        </button>
        {children}
        <MoreButton inline label={`More for ${track.title}`} onOpen={context.openFrom} />
      </div>
      {context.menu}
    </li>
  );
}
