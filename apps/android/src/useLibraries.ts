import { useEffect, useState } from "react";
import { allPages, list_libraries, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { holdsAnyKind } from "@foxytail/features";

export function useLibraries(api: Api, kinds: readonly string[]) {
  const [libraries, setLibraries] = useState<Library[] | null>(null);
  useEffect(() => {
    let active = true;
    void allPages((query) => list_libraries(api, query))
      .catch(() => [])
      .then((all) => {
        if (active) setLibraries(all.filter((library) => holdsAnyKind(library, kinds)));
      });
    return () => {
      active = false;
    };
  }, [api, kinds.join()]);
  return libraries;
}
