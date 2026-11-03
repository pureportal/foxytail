import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import Media from "./specs/NativeMedia";
import { videoSnapshot, type VideoSnapshot } from "./playbackSnapshot";

export function useVideoPlayback(
  api: Api | null,
  identity: Identity | null,
  onError: (error: unknown) => void,
) {
  const [video, setVideo] = useState<VideoSnapshot | null>(null);
  useEffect(() => {
    setVideo(null);
    if (!api || !identity) return;
    let disposed = false;
    let polling = false;
    const refresh = () => {
      if (polling) return;
      polling = true;
      void Media.videoSnapshot()
        .then((text) => {
          if (!disposed) setVideo(videoSnapshot(text));
        })
        .catch((error: unknown) => {
          if (!disposed) onError(error);
        })
        .finally(() => {
          polling = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [api, identity?.session_id, identity?.profile_id, identity?.unlocked, onError]);
  return video;
}
