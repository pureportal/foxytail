import type { Api } from "@foxytail/sdk";
import { SelectFilter } from "./FilterSheet";
import { useLibraries } from "./useLibraries";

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
  const libraries = useLibraries(api, kinds);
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
