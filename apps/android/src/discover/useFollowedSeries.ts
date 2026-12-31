import { useCallback, useEffect, useState } from "react";
import { followedSeriesIds, setSeriesFollowed } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";

const nothing: ReadonlySet<string> = new Set();

function withSeries(ids: ReadonlySet<string>, id: string, followed: boolean) {
  const next = new Set(ids);
  if (followed) next.add(id);
  else next.delete(id);
  return next;
}

export function useFollowedSeries(
  api: Api,
  run: (work: () => Promise<void>) => Promise<void>,
  enabled: boolean,
) {
  const [followed, setFollowed] = useState(nothing);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void run(async () => {
      const ids = await followedSeriesIds(api);
      if (active) setFollowed(ids);
    });
    return () => {
      active = false;
    };
  }, [api, run, enabled]);
  const follow = useCallback(
    (id: string, value: boolean) => {
      setFollowed((current) => withSeries(current, id, value));
      void run(async () => {
        try {
          await setSeriesFollowed(api, id, value);
        } catch (error) {
          setFollowed((current) => withSeries(current, id, !value));
          throw error;
        }
      });
    },
    [api, run],
  );
  return { followed, follow };
}
