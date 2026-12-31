import { useEffect, useRef, useState, type ReactNode } from "react";
import type { YoutubeChannel, YoutubePlaylist, YoutubeVideo } from "@foxytail/contracts";
import {
  youtubeDuration,
  youtubeMeta,
  youtubeProgress,
  youtubeRemaining,
  youtubeSubscribers,
  youtubeVideoCount,
  type YoutubeView,
} from "@foxytail/features";
import { useContextMenu } from "../ContextMenu";
import { Icon } from "../Icon";
import { LoadFailed } from "../LoadFailed";
import { useFailedLoad } from "../LoadRetry";

export type OpenView = (view: YoutubeView) => void;

function Thumbnail({ src, children }: { src?: string | null; children?: ReactNode }) {
  return (
    <span className="yt-thumb" aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <Icon name="youtube" />}
      {children}
    </span>
  );
}

function VideoBadge({ video }: { video: YoutubeVideo }) {
  if (video.live === "live") return <span className="yt-badge yt-badge-live">Live</span>;
  if (video.live === "upcoming") return <span className="yt-badge">Upcoming</span>;
  if (!video.durationSeconds) return null;
  return <span className="yt-badge">{youtubeDuration(video.durationSeconds)}</span>;
}

export function Avatar({ src, large = false }: { src?: string | null; large?: boolean }) {
  return (
    <span className={large ? "yt-avatar yt-avatar-large" : "yt-avatar"} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <Icon name="user" />}
    </span>
  );
}

export function VideoCard({
  video,
  open,
  list = null,
  compact = false,
  index,
  current = false,
  onDismiss,
}: {
  video: YoutubeVideo;
  open: OpenView;
  list?: string | null;
  compact?: boolean;
  index?: number;
  current?: boolean;
  onDismiss?: () => void;
}) {
  const progress = youtubeProgress(video);
  const watch = () => open({ kind: "watch", video: video.id, list, start: null });
  const channel = () => open({ kind: "channel", channel: video.channelId, tab: "videos" });
  const classes = ["yt-video", compact && "yt-video-compact", video.watched && "yt-video-watched"];
  const context = useContextMenu(`${video.title} actions`, () => [
    { label: progress !== null ? "Resume" : "Play", icon: "play", onSelect: watch },
    { label: "Go to channel", icon: "user", onSelect: channel },
    ...(onDismiss
      ? [{ label: "Remove from Continue watching", icon: "close" as const, onSelect: onDismiss }]
      : []),
  ]);
  return (
    <li
      className={classes.filter(Boolean).join(" ")}
      data-media-id={video.id}
      aria-current={current ? "true" : undefined}
    >
      {index !== undefined && <span className="yt-video-index">{index}</span>}
      <button
        type="button"
        className="yt-video-thumb"
        tabIndex={-1}
        aria-hidden="true"
        onClick={watch}
        {...context.triggerProps}
      >
        <Thumbnail src={video.thumbnail}>
          {video.watched && <span className="yt-badge yt-badge-watched">Watched</span>}
          <VideoBadge video={video} />
          {progress !== null && (
            <span className="yt-progress">
              <span style={{ inlineSize: `${progress}%` }} />
            </span>
          )}
        </Thumbnail>
      </button>
      <div className="yt-video-body">
        {!compact && (
          <button
            type="button"
            className="yt-video-avatar"
            tabIndex={-1}
            aria-hidden="true"
            onClick={channel}
          >
            <Avatar src={video.channelAvatar} />
          </button>
        )}
        <div className="yt-video-text">
          <button
            type="button"
            className="yt-video-title"
            onClick={watch}
            {...context.triggerProps}
          >
            {video.title}
          </button>
          <span className="yt-video-meta">
            <button type="button" className="yt-channel-link" onClick={channel}>
              {video.channelTitle}
            </button>
            <span>{youtubeRemaining(video) ?? youtubeMeta(video)}</span>
          </span>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          className="yt-dismiss icon-button"
          aria-label={`Remove ${video.title} from Continue watching`}
          onClick={onDismiss}
        >
          <Icon name="close" />
        </button>
      )}
      {context.menu}
    </li>
  );
}

export function VideoGrid({
  videos,
  open,
  label,
  list = null,
}: {
  videos: YoutubeVideo[];
  open: OpenView;
  label: string;
  list?: string | null;
}) {
  return (
    <ul className="yt-grid" aria-label={label}>
      {videos.map((video) => (
        <VideoCard key={video.id} video={video} open={open} list={list} />
      ))}
    </ul>
  );
}

export function Shelf({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = `yt-shelf-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section className="yt-shelf" aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

export function VideoRow({
  videos,
  open,
  label,
  onDismiss,
}: {
  videos: YoutubeVideo[];
  open: OpenView;
  label: string;
  onDismiss?: (video: YoutubeVideo) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const measure = () =>
      setEdges({
        start: node.scrollLeft <= 4,
        end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 4,
      });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    node.addEventListener("scroll", measure, { passive: true });
    return () => {
      resize.disconnect();
      node.removeEventListener("scroll", measure);
    };
  }, [videos]);
  const scroll = (direction: 1 | -1) =>
    list.current?.scrollBy({
      left: direction * list.current.clientWidth * 0.9,
      behavior: "smooth",
    });
  return (
    <div className="yt-row-frame">
      <ul ref={list} className="yt-row" aria-label={label}>
        {videos.map((video) => (
          <VideoCard
            key={video.id}
            video={video}
            open={open}
            onDismiss={onDismiss && (() => onDismiss(video))}
          />
        ))}
      </ul>
      {!edges.start && (
        <button
          type="button"
          className="yt-row-scroll yt-row-back icon-button"
          aria-label={`Scroll ${label} back`}
          onClick={() => scroll(-1)}
        >
          <Icon name="chevronLeft" />
        </button>
      )}
      {!edges.end && (
        <button
          type="button"
          className="yt-row-scroll yt-row-forward icon-button"
          aria-label={`Scroll ${label} forward`}
          onClick={() => scroll(1)}
        >
          <Icon name="chevronRight" />
        </button>
      )}
    </div>
  );
}

export function ChannelCard({ channel, open }: { channel: YoutubeChannel; open: OpenView }) {
  return (
    <li className="yt-channel-card">
      <button
        type="button"
        onClick={() => open({ kind: "channel", channel: channel.id, tab: "videos" })}
      >
        <Avatar src={channel.avatar} />
        <strong>{channel.title}</strong>
        {channel.subscriberCount !== null && channel.subscriberCount !== undefined && (
          <span>{youtubeSubscribers(channel.subscriberCount)}</span>
        )}
      </button>
    </li>
  );
}

export function PlaylistCard({ playlist, open }: { playlist: YoutubePlaylist; open: OpenView }) {
  return (
    <li className="yt-video yt-playlist-card">
      <button
        type="button"
        className="yt-video-thumb"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => open({ kind: "playlist", list: playlist.id })}
      >
        <Thumbnail src={playlist.thumbnail}>
          <span className="yt-playlist-count">
            <Icon name="chapters" />
            {playlist.itemCount !== null && playlist.itemCount !== undefined
              ? youtubeVideoCount(playlist.itemCount)
              : null}
          </span>
        </Thumbnail>
      </button>
      <div className="yt-video-text">
        <button
          type="button"
          className="yt-video-title"
          onClick={() => open({ kind: "playlist", list: playlist.id })}
        >
          {playlist.title}
        </button>
        {playlist.channelTitle && (
          <span className="yt-video-meta">
            <span>{playlist.channelTitle}</span>
          </span>
        )}
      </div>
    </li>
  );
}

export function YoutubeSkeleton({ count = 8 }: { count?: number }) {
  const retry = useFailedLoad();
  if (retry) return <LoadFailed retry={retry} />;
  return (
    <ul className="yt-grid yt-skeleton" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="yt-video">
          <span className="yt-thumb" />
          <span className="yt-skeleton-line" />
          <span className="yt-skeleton-line yt-skeleton-short" />
        </li>
      ))}
    </ul>
  );
}
