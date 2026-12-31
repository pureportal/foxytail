import { useState } from "react";
import { ToastAndroid } from "react-native";
import { scan_library, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { Button } from "./controls";
import { ThemedModal } from "./ThemedModal";

export function ManageLibraries({
  api,
  libraries,
  library,
  run,
  manage,
}: {
  api: Api;
  libraries: readonly Library[];
  library: string;
  run: (work: () => Promise<void>) => Promise<void>;
  manage: () => void;
}) {
  const [open, setOpen] = useState(false);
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
                  await scan_library(api, { id: entry.id });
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
