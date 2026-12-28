import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { isSeriesFollowed, setSeriesFollowed } from "@foxytail/features";
import { Button } from "./controls";

export function DiscoverFollow({
  api,
  tmdbId,
  run,
}: {
  api: Api;
  tmdbId: string;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [followed, setFollowed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void run(async () => {
      const value = await isSeriesFollowed(api, tmdbId);
      if (current) setFollowed(value);
    });
    return () => {
      current = false;
    };
  }, [api, run, tmdbId]);
  if (followed === null) return null;
  return (
    <Button
      icon="bell"
      title={followed ? "Following" : "Follow"}
      selected={followed}
      busy={busy}
      action={() => {
        setBusy(true);
        void run(async () => {
          await setSeriesFollowed(api, tmdbId, !followed);
          setFollowed(!followed);
        }).finally(() => setBusy(false));
      }}
    />
  );
}
