import { useEffect, useState } from "react";
import { catalog_libraries, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { holdsAnyKind } from "@foxytail/features";

export function useLibraries(api: Api, kinds: readonly string[]) {
  const [libraries, setLibraries] = useState<Library[]>([]);
  useEffect(() => {
    let active = true;
    void catalog_libraries(api)
      .then((all) => {
        if (active) setLibraries(all.filter((library) => holdsAnyKind(library, kinds)));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, kinds.join()]);
  return libraries;
}
