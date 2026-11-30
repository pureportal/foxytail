import { showDialog } from "../../ConfirmDialog";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { catalog_delete_library, catalog_update_library, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { libraryItemsLabel } from "@foxytail/features";
import { ActionRow, Button, Check, Field, useStyles } from "../../controls";
import { usePalette } from "../../palette";
import { Text } from "../../ThemedText";
import { Advanced } from "../advanced";
import { Dialog } from "./Dialog";
import { useAction, type Run } from "./actions";

export type LibraryCardProps = {
  api: Api;
  library: Library;
  sections: Library[];
  scanning: boolean;
  scanned: boolean;
  refresh: () => Promise<void>;
  run: Run;
  scan: () => void;
  openMetadata: () => void;
  openSchedule: () => void;
};

function RenameLibrary({
  api,
  library,
  refresh,
  close,
}: {
  api: Api;
  library: Library;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { busy, error, act } = useAction();
  const [name, setName] = useState(library.name);
  return (
    <Dialog
      title="Rename library"
      close={close}
      busy={busy}
      dirty={name !== library.name}
      error={error}
    >
      <Field label="Name" value={name} onChangeText={setName} maxLength={120} editable={!busy} />
      <Button
        title="Rename library"
        primary
        busy={busy}
        disabled={!name.trim()}
        action={() =>
          void act(async () => {
            await catalog_update_library(api, { id: library.id }, { name });
            await refresh();
            close();
          })
        }
      />
    </Dialog>
  );
}

export function LibraryHeader({
  api,
  library,
  sections,
  summary,
  scanning,
  scanned,
  scan,
  refresh,
  run,
}: Pick<
  LibraryCardProps,
  "api" | "library" | "sections" | "scanning" | "scanned" | "scan" | "refresh" | "run"
> & { summary?: string }) {
  const styles = useStyles();
  const palette = usePalette();
  const [renaming, setRenaming] = useState(false);
  const remove = () =>
    showDialog(
      "Delete library",
      `${library.name} and its titles will be removed from Foxytail. Files on disk stay.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete library",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              await catalog_delete_library(api, { id: library.id });
              await refresh();
            }),
        },
      ],
    );
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={styles.section}>
        {library.name}
      </Text>
      <Text style={styles.muted}>
        {[summary, libraryItemsLabel(sections)].filter(Boolean).join(" · ")}
        {!library.available && <Text style={{ color: palette.warning }}> · Offline</Text>}
        {scanned && " · Scan started"}
      </Text>
      <ActionRow>
        <Button
          title={scanning ? "Scanning…" : "Scan"}
          icon="refresh"
          label={`Scan ${library.name}`}
          busy={scanning}
          action={scan}
        />
        <Button
          title="Rename"
          icon="edit"
          label={`Rename ${library.name}`}
          action={() => setRenaming(true)}
        />
        <Button
          destructive
          title="Delete"
          icon="trash"
          label={`Delete ${library.name}`}
          action={remove}
        />
      </ActionRow>
      {renaming && (
        <RenameLibrary
          api={api}
          library={library}
          refresh={refresh}
          close={() => setRenaming(false)}
        />
      )}
    </View>
  );
}

export function LibraryFooter({
  api,
  library,
  refresh,
  run,
  openMetadata,
  openSchedule,
  children,
}: Pick<
  LibraryCardProps,
  "api" | "library" | "refresh" | "run" | "openMetadata" | "openSchedule"
> & { children: ReactNode }) {
  const [managed, setManaged] = useState<boolean | null>(null);
  return (
    <View style={{ gap: 4, paddingTop: 4 }}>
      <ActionRow>{children}</ActionRow>
      <Check
        label="Download target"
        value={managed ?? library.managed}
        disabled={managed !== null}
        change={(value) => {
          setManaged(value);
          void run(async () => {
            try {
              await catalog_update_library(api, { id: library.id }, { managed: value });
              await refresh();
            } finally {
              setManaged(null);
            }
          });
        }}
      />
      <Advanced>
        <ActionRow>
          <Button title="Metadata sources" action={openMetadata} />
          <Button title="Scan schedule" action={openSchedule} />
        </ActionRow>
      </Advanced>
    </View>
  );
}
