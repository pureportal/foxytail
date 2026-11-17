import { useEffect, useState } from "react";
import { catalog_libraries, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { holdsAnyKind } from "@foxytail/features";
import { SelectFilter } from "./FilterSheet";

export function LibraryFilter({
  api,
  kinds,
  value,
  onChange,
}: {
  api: Api;
  kinds: readonly string[];
  value: string;
  onChange: (library: string) => void;
}) {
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
  if (libraries.length < 2 && !value) return null;
  return (
    <SelectFilter
      label="Library"
      value={value}
      options={[
        ["", "All libraries"],
        ...libraries.map((library) => [library.id, library.name] as const),
      ]}
      change={onChange}
    />
  );
}
