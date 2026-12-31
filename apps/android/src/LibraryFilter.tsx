import type { Library } from "@foxytail/contracts";
import { SelectFilter } from "./FilterSheet";

export function LibraryFilter({
  libraries,
  value,
  onChange,
}: {
  libraries: readonly Library[];
  value: string;
  onChange: (library: string) => void;
}) {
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
