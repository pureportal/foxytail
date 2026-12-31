import { useEffect, useState } from "react";
import {
  delete_youtube_progress,
  list_youtube_feed,
  get_youtube_home,
  type Api,
} from "@foxytail/sdk";
import type { YoutubeHome as Home, YoutubeVideo } from "@foxytail/contracts";
import { youtubeFeedGroups, youtubeFeedPreview, youtubeRegion } from "@foxytail/features";
import { Shelf, VideoGrid, VideoRow, YoutubeSkeleton, type OpenView } from "./YoutubeCards";

export function YoutubeHome({
  api,
  open,
  run,
}: {
  api: Api;
  open: OpenView;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [home, setHome] = useState<Home | null>(null);
  const [homeSettled, setHomeSettled] = useState(false);
  const [feed, setFeed] = useState<YoutubeVideo[]>([]);
  const [feedSettled, setFeedSettled] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    void run(async () =>
      setHome(await get_youtube_home(api, { region: youtubeRegion(navigator.language) })),
    ).finally(() => setHomeSettled(true));
    void run(async () => setFeed((await list_youtube_feed(api)).items)).finally(() =>
      setFeedSettled(true),
    );
  }, [api, run]);
  const dismiss = (video: YoutubeVideo) =>
    run(async () => {
      await delete_youtube_progress(api, { id: video.id });
      setHome(
        (current) =>
          current && {
            ...current,
            continueWatching: current.continueWatching.filter((item) => item.id !== video.id),
          },
      );
    });
  if (!homeSettled) return <YoutubeSkeleton />;
  return (
    <div className="yt-home">
      {home && home.continueWatching.length > 0 && (
        <Shelf title="Continue watching">
          <VideoRow
            videos={home.continueWatching}
            open={open}
            label="Continue watching"
            onDismiss={(video) => void dismiss(video)}
          />
        </Shelf>
      )}
      {!feedSettled ? (
        <Shelf title="New from subscriptions">
          <YoutubeSkeleton />
        </Shelf>
      ) : (
        feed.length > 0 && (
          <Shelf
            title="New from subscriptions"
            action={
              <button type="button" onClick={() => open({ kind: "subscriptions" })}>
                All channels
              </button>
            }
          >
            {youtubeFeedGroups(expanded ? feed : feed.slice(0, youtubeFeedPreview)).map((group) => (
              <div key={group.label} className="yt-feed-group">
                <h3>{group.label}</h3>
                <VideoGrid videos={group.videos} open={open} label={group.label} />
              </div>
            ))}
            {!expanded && feed.length > youtubeFeedPreview && (
              <button type="button" className="yt-show-more" onClick={() => setExpanded(true)}>
                Show more
              </button>
            )}
          </Shelf>
        )
      )}
      {feedSettled && home && home.popular.length > 0 && (
        <Shelf title="Popular">
          <VideoRow videos={home.popular} open={open} label="Popular" />
        </Shelf>
      )}
    </div>
  );
}
