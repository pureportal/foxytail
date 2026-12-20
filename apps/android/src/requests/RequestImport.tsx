import { useEffect, useState } from "react";
import { holdsKind } from "@foxytail/features";
import { allPages, list_libraries, type Api } from "@foxytail/sdk";
import type { Library, MediaRequest } from "@foxytail/contracts";
import { ImportReview } from "../ImportReview";

export function RequestImport({
  api,
  request,
  download,
  run,
  close,
  changed,
}: {
  api: Api;
  request: MediaRequest;
  download: string;
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
  changed: () => Promise<void>;
}) {
  const [libraries, setLibraries] = useState<Library[]>([]);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const found = await allPages((query) => list_libraries(api, query));
      if (!active) return;
      setLibraries(
        found.filter(
          (library) =>
            library.available &&
            holdsKind(library, request.kind) &&
            (!library.protected || request.protected),
        ),
      );
    });
    return () => {
      active = false;
    };
  }, [api, run, request.kind, request.protected]);
  return (
    <ImportReview
      api={api}
      download={download}
      libraries={libraries}
      run={run}
      close={close}
      changed={changed}
    />
  );
}
