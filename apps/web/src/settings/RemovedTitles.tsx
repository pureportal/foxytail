import { catalog_purge_removed_titles, catalog_removed_titles, type Api } from "@foxytail/sdk";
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
      const removed = await catalog_removed_titles(api);
      if (!disposed) setCount(removed.count);
    });
    return () => {
      disposed = true;
    };
  }, [api, run, revision]);
  if (count === 0) return null;
  const label = `${count} removed ${count === 1 ? "title" : "titles"}`;
  return (
    <div className="removed-titles">
      <span>{label}</span>
      <button
        className="danger"
        onClick={() =>
          void run(async () => {
            if (
              !(await confirm(
                `Watched states, favorites, watchlist and collection entries of ${label} will be deleted permanently.`,
                "Delete",
              ))
            )
              return;
            await catalog_purge_removed_titles(api);
            setCount(0);
          })
        }
      >
        Delete
      </button>
    </div>
  );
}
