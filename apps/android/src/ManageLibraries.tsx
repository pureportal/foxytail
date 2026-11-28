import { useState } from "react";
import { ToastAndroid } from "react-native";
import type { Api } from "@foxytail/sdk";
import { Button } from "./controls";
import { ThemedModal } from "./ThemedModal";
import { useLibraries } from "./useLibraries";

export function ManageLibraries({
  api,
  kinds,
  library,
  run,
  manage,
}: {
  api: Api;
  kinds: readonly string[];
  library: string;
  run: (work: () => Promise<void>) => Promise<void>;
  manage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const libraries = useLibraries(api, kinds);
  const scoped = library ? libraries.filter((entry) => entry.id === library) : libraries;
  return (
    <>
      <Button icon="library" title="Manage" action={() => setOpen(true)} />
      {open && (
        <ThemedModal title="Manage libraries" close={() => setOpen(false)}>
          {scoped.map((entry) => (
            <Button
              key={entry.id}
              icon="refresh"
              title={scoped.length === 1 ? "Scan library" : `Scan ${entry.name}`}
              action={() => {
                setOpen(false);
                void run(async () => {
                  await api.request(`/api/v1/libraries/${entry.id}/scan`, "POST");
                  ToastAndroid.show(`${entry.name} scan started`, ToastAndroid.SHORT);
                });
              }}
            />
          ))}
          <Button
            icon="library"
            title="Library settings"
            action={() => {
              setOpen(false);
              manage();
            }}
          />
        </ThemedModal>
      )}
    </>
  );
}
