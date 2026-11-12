import { useCallback, useEffect, useRef, useState } from "react";
import {
  youtube_playlist,
  youtube_rate,
  youtube_save_progress,
  youtube_subscribe,
  youtube_video,
  type Api,
} from "@foxytail/sdk";
import type {
  YoutubeChapter,
  YoutubePlaylistPage,
  YoutubeRating,
  YoutubeVideoDetail,
} from "@foxytail/contracts";
import {
  descriptionParts,
  youtubeCount,
  youtubeDuration,
  youtubeMeta,
  youtubeResume,
  youtubeSubscribers,
} from "@foxytail/features";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import { Avatar, VideoCard, type OpenView } from "./YoutubeCards";
import {
  YoutubePlayer,
  type PlayerProgress,
  type PlayerState,
  type YoutubePlayerHandle,
} from "./YoutubePlayer";

const SAVE_INTERVAL = 10_000;

function Description({ text, seek }: { text: string; seek: (seconds: number) => void }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const long = text.length > 280 || text.split("\n").length > 4;
  return (
    <div className={open || !long ? "yt-description" : "yt-description yt-description-clamped"}>
      <p>
        {descriptionParts(text).map((part, index) =>
          part.kind === "link" ? (
            <a key={index} href={part.href} target="_blank" rel="noreferrer noopener">
              {part.text}
            </a>
          ) : part.kind === "time" ? (
            <button
              key={index}
              type="button"
              className="yt-time"
              onClick={() => seek(part.seconds)}
            >
              {part.text}
            </button>
          ) : (
            <span key={index}>{part.text}</span>
          ),
        )}
      </p>
      {long && (
        <button type="button" className="yt-more" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function Chapters({
  chapters,
  position,
  seek,
}: {
  chapters: YoutubeChapter[];
  position: number;
  seek: (seconds: number) => void;
}) {
  if (!chapters.length) return null;
  const current = chapters.findLastIndex((chapter) => chapter.start_seconds <= position);
  return (
    <section className="yt-chapters" aria-labelledby="yt-chapters-title">
      <h2 id="yt-chapters-title">Chapters</h2>
      <ol>
        {chapters.map((chapter, index) => (
          <li key={chapter.start_seconds}>
            <button
              type="button"
              aria-current={index === current ? "true" : undefined}
              onClick={() => seek(chapter.start_seconds)}
            >
              <span>{youtubeDuration(chapter.start_seconds)}</span>
              {chapter.title}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function YoutubeWatch({
  api,
  video,
  list,
  start,
  open,
  replace,
  run,
}: {
  api: Api;
  video: string;
  list: string | null;
  start: number | null;
  open: OpenView;
  replace: OpenView;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [detail, setDetail] = useState<YoutubeVideoDetail | null>(null);
  const [queue, setQueue] = useState<YoutubePlaylistPage | null>(null);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useState(false);
  const player = useRef<YoutubePlayerHandle>(null);
  const saved = useRef(0);
  useEffect(() => {
    setDetail(null);
    setPosition(0);
    void run(async () => setDetail(await youtube_video(api, { id: video })));
  }, [api, run, video]);
  useEffect(() => {
    if (!list) {
      setQueue(null);
      return;
    }
    void run(async () => setQueue(await youtube_playlist(api, { id: list })));
  }, [api, run, list]);
  const latest = useRef<PlayerProgress | null>(null);
  const save = useCallback(
    (progress: PlayerProgress) => {
      if (progress.position < 1) return;
      saved.current = Date.now();
      void run(() =>
        youtube_save_progress(
          api,
          { id: video },
          {
            position_seconds: progress.position,
            duration_seconds: progress.duration ?? undefined,
          },
        ),
      );
    },
    [api, run, video],
  );
  useEffect(() => {
    latest.current = null;
    return () => {
      if (latest.current) save(latest.current);
    };
  }, [save]);
  const next = queue?.items[queue.items.findIndex((item) => item.id === video) + 1];
  const onState = (state: PlayerState) => {
    const progress = latest.current;
    if ((state === "paused" || state === "ended") && progress) save(progress);
    if (state === "ended" && next) replace({ kind: "watch", video: next.id, list, start: null });
  };
  const onTime = (progress: PlayerProgress) => {
    latest.current = progress;
    setPosition(progress.position);
    if (Date.now() - saved.current > SAVE_INTERVAL) save(progress);
  };
  const seek = (seconds: number) => {
    player.current?.seekTo(seconds);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const rate = (rating: YoutubeRating) =>
    run(async () => {
      if (!detail) return;
      setBusy(true);
      try {
        await youtube_rate(api, { id: video }, { rating });
        setDetail({
          ...detail,
          rating,
          like_count:
            detail.like_count === null || detail.like_count === undefined
              ? detail.like_count
              : detail.like_count +
                (rating === "like" ? 1 : 0) -
                (detail.rating === "like" ? 1 : 0),
        });
      } finally {
        setBusy(false);
      }
    });
  const subscribe = () =>
    run(async () => {
      if (!detail) return;
      setBusy(true);
      try {
        const result = await youtube_subscribe(
          api,
          { id: detail.channel.id },
          { subscribed: !detail.subscribed },
        );
        setDetail({ ...detail, subscribed: result.subscribed });
      } finally {
        setBusy(false);
      }
    });
  const share = async () => {
    const link = new URL("https://youtu.be/");
    link.pathname = `/${video}`;
    const seconds = Math.floor(latest.current?.position ?? 0);
    if (seconds >= 5) link.searchParams.set("t", String(seconds));
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: detail?.video.title, url: link.toString() });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        throw error;
      }
      return;
    }
    await navigator.clipboard.writeText(link.toString());
    setShared(true);
    window.setTimeout(() => setShared(false), 2000);
  };
  const resume = start ?? (detail ? youtubeResume(detail.video) : null);
  return (
    <div className="yt-watch">
      <div className="yt-watch-main">
        <div className="yt-stage">
          {detail?.video.thumbnail && (
            <img className="yt-ambient" src={detail.video.thumbnail} alt="" aria-hidden="true" />
          )}
          {detail ? (
            <YoutubePlayer
              key={video}
              ref={player}
              video={video}
              title={detail.video.title}
              start={resume}
              onState={onState}
              onTime={onTime}
            />
          ) : (
            <div className="yt-player yt-player-loading">
              <Spinner label="Loading video" />
            </div>
          )}
        </div>
        {detail && (
          <>
            <h1 className="yt-watch-title">{detail.video.title}</h1>
            <div className="yt-watch-bar">
              <div className="yt-watch-owner">
                <button
                  type="button"
                  className="yt-watch-channel"
                  onClick={() =>
                    open({ kind: "channel", channel: detail.channel.id, tab: "videos" })
                  }
                >
                  <Avatar src={detail.channel.avatar} />
                  <span>
                    <strong>{detail.channel.title}</strong>
                    {detail.channel.subscriber_count !== null &&
                      detail.channel.subscriber_count !== undefined && (
                        <small>{youtubeSubscribers(detail.channel.subscriber_count)}</small>
                      )}
                  </span>
                </button>
                <button
                  type="button"
                  className={
                    detail.subscribed ? "yt-subscribe yt-subscribed" : "yt-subscribe primary"
                  }
                  aria-pressed={detail.subscribed}
                  disabled={busy}
                  onClick={() => void subscribe()}
                >
                  <Icon name={detail.subscribed ? "bellRing" : "bell"} />
                  {detail.subscribed ? "Subscribed" : "Subscribe"}
                </button>
              </div>
              <span className="yt-watch-actions">
                <span className="yt-rating" role="group" aria-label="Rating">
                  <button
                    type="button"
                    aria-pressed={detail.rating === "like"}
                    aria-label="Like"
                    disabled={busy}
                    onClick={() => void rate(detail.rating === "like" ? "none" : "like")}
                  >
                    <Icon name="thumbsUp" filled={detail.rating === "like"} />
                    {detail.like_count !== null && detail.like_count !== undefined && (
                      <span>{youtubeCount(detail.like_count)}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-pressed={detail.rating === "dislike"}
                    aria-label="Dislike"
                    disabled={busy}
                    onClick={() => void rate(detail.rating === "dislike" ? "none" : "dislike")}
                  >
                    <Icon name="thumbsDown" filled={detail.rating === "dislike"} />
                  </button>
                </span>
                <button type="button" className="button-with-icon" onClick={() => void run(share)}>
                  <Icon name={shared ? "check" : "link"} />
                  {shared ? "Copied" : "Share"}
                </button>
                <a
                  className="button button-with-icon"
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(video)}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <Icon name="external" />
                  YouTube
                </a>
              </span>
            </div>
            <div className="yt-watch-about">
              <p className="yt-watch-meta">{youtubeMeta(detail.video)}</p>
              <Description text={detail.description} seek={seek} />
              {detail.tags.length > 0 && (
                <ul className="yt-tags" aria-label="Tags">
                  {detail.tags.slice(0, 8).map((tag) => (
                    <li key={tag}>
                      <button type="button" onClick={() => open({ kind: "results", query: tag })}>
                        #{tag}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Chapters chapters={detail.chapters} position={position} seek={seek} />
          </>
        )}
      </div>
      <aside className="yt-watch-side">
        {queue ? (
          <section aria-labelledby="yt-queue-title">
            <h2 id="yt-queue-title">{queue.playlist?.title ?? "Liked videos"}</h2>
            <ol className="yt-list">
              {queue.items.map((item, index) => (
                <VideoCard
                  key={item.id}
                  video={item}
                  open={open}
                  list={list}
                  compact
                  index={index + 1}
                  current={item.id === video}
                />
              ))}
            </ol>
          </section>
        ) : (
          detail &&
          detail.more_from_channel.length > 0 && (
            <section aria-labelledby="yt-more-title">
              <h2 id="yt-more-title">More from {detail.channel.title}</h2>
              <ul className="yt-list">
                {detail.more_from_channel.map((item) => (
                  <VideoCard key={item.id} video={item} open={open} compact />
                ))}
              </ul>
            </section>
          )
        )}
      </aside>
    </div>
  );
}
