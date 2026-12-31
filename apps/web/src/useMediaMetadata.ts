import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Item } from "@foxytail/contracts";
import { Artwork } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";

export function useMediaMetadata(api: Api, item: Item, ready: boolean) {
  const model = useMemo(() => new Artwork(api), [api]);
  const { image } = useSyncExternalStore(model.subscribe, model.getSnapshot);
  useEffect(() => {
    if (item.artwork && !item.protected) void model.load(item.artwork);
    return () => model.clear();
  }, [model, item]);
  useEffect(() => {
    if (!ready || item.protected || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: item.title,
      artist: String(item.metadata.artist ?? ""),
      album: String(item.metadata.album ?? ""),
      artwork: image ? [{ src: image.url, type: "image/jpeg" }] : [],
    });
    return () => {
      navigator.mediaSession.metadata = null;
    };
  }, [item, image, ready]);
}
