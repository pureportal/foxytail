import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { catalog_libraries, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { holdsAnyKind } from "@foxytail/features";
import { Button } from "./controls";

export function LibraryChips({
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
    <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
      <Button title="All" selected={!value} action={() => onChange("")} />
      {libraries.map((library) => (
        <Button
          key={library.id}
          title={library.name}
          selected={value === library.id}
          action={() => onChange(library.id)}
        />
      ))}
    </ScrollView>
  );
}
