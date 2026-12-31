import { purge_removed_titles, count_removed_titles, type Api } from "@foxytail/sdk";
import { useEffect, useState } from "react";
import { useConfirm } from "../Confirmation";

export function RemovedTitles({
  api,
  revision,
  run,
}: {
  api: Api;
  revision: unknown;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const [count, setCount] = useState(0);
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      const removed = await count_removed_titles(api);
      if (!disposed) setCount(removed.count);
    });
    return () => {
      disposed = true;
    };
  }, [api, run, revision]);
  if (count === 0) return null;
  const label = `${count.toLocaleString()} ${count === 1 ? "title" : "titles"} no longer on disk`;
  return (
    <div className="removed-titles">
      <span>{label}</span>
      <button
        onClick={() =>
          void run(async () => {
            if (
              !(await confirm(
                `Watched states, favorites, watchlist and collection entries of ${label} will be deleted permanently.`,
                "Delete history",
              ))
            )
              return;
            await purge_removed_titles(api);
            setCount(0);
          })
        }
      >
        Delete history
      </button>
    </div>
  );
}
