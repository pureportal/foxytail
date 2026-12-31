import { useEffect, useState } from "react";
import { View } from "react-native";
import { allPages, add_library_folder, create_library, list_disks, type Api } from "@foxytail/sdk";
import type { Library, StorageDisk } from "@foxytail/contracts";
import { diskLabel } from "@foxytail/features";
import { Choice } from "../../Choice";
import { Button, Field, IconButton, Loading, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { Dialog } from "./Dialog";
import { FolderField } from "./FolderField";
import { useAction } from "./actions";

type DiskRow = { key: number; disk: string; folder: string };

function useStorageDisks(api: Api) {
  const [disks, setDisks] = useState<StorageDisk[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    allPages((query) => list_disks(api, query)).then(
      (found) => active && setDisks(found),
      () => active && setError("Disks could not be read. Check the server and try again."),
    );
    return () => {
      active = false;
    };
  }, [api]);
  return { disks, error };
}

function DiskFields({
  api,
  disks,
  row,
  change,
  disabled,
}: {
  api: Api;
  disks: StorageDisk[];
  row: DiskRow;
  change: (row: DiskRow) => void;
  disabled: boolean;
}) {
  return (
    <>
      <Choice
        label="Disk"
        value={row.disk}
        disabled={disabled}
        options={disks.map((disk) => ({ id: disk.path, label: diskLabel(disk) }))}
        change={(disk) => change({ ...row, disk })}
      />
      <FolderField
        api={api}
        disk={row.disk}
        folder={row.folder}
        change={(folder) => change({ ...row, folder })}
        disabled={disabled}
      />
    </>
  );
}

export function LibraryForm({
  api,
  close,
  saved,
}: {
  api: Api;
  close: () => void;
  saved: () => Promise<void>;
}) {
  const styles = useStyles();
  const { disks, error: diskError } = useStorageDisks(api);
  const { busy, error, act } = useAction();
  const [name, setName] = useState("Media");
  const [rows, setRows] = useState<DiskRow[] | null>(null);
  const [next, setNext] = useState(1);
  useEffect(() => {
    if (disks?.length) setRows([{ key: 0, disk: disks[0].path, folder: "" }]);
  }, [disks]);
  const update = (row: DiskRow) =>
    setRows((current) => current?.map((entry) => (entry.key === row.key ? row : entry)) ?? null);
  return (
    <Dialog
      title="Add library"
      steady
      close={close}
      busy={busy}
      dirty={name !== "Media" || (rows?.some((row) => row.folder !== "") ?? false)}
      error={diskError || error}
    >
      {!disks && !diskError && <Loading />}
      {disks && !disks.length && (
        <Text accessibilityRole="alert" style={styles.error}>
          No disks found in the server's media folders.
        </Text>
      )}
      {disks && rows && (
        <>
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            maxLength={120}
            editable={!busy}
          />
          <Text style={styles.label}>Disks</Text>
          {rows.map((row) => (
            <View key={row.key} style={[styles.row, { gap: 8 }]}>
              <DiskFields api={api} disks={disks} row={row} change={update} disabled={busy} />
              {rows.length > 1 && (
                <IconButton
                  icon="close"
                  label="Remove disk"
                  disabled={busy}
                  action={() => setRows(rows.filter((entry) => entry.key !== row.key))}
                />
              )}
            </View>
          ))}
          <View style={styles.row}>
            <Button
              title="Add disk"
              icon="plus"
              disabled={busy || rows.length >= Math.min(16, disks.length)}
              action={() => {
                setRows([
                  ...rows,
                  { key: next, disk: disks[rows.length % disks.length].path, folder: "" },
                ]);
                setNext(next + 1);
              }}
            />
          </View>
          <Button
            title="Add library"
            primary
            busy={busy}
            disabled={!name.trim()}
            action={() =>
              void act(async () => {
                await create_library(api, {
                  name,
                  roots: rows.map((row) => ({ disk: row.disk, folder: row.folder })),
                });
                await saved();
                close();
              })
            }
          />
        </>
      )}
    </Dialog>
  );
}

export function AddDisk({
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
  const { disks, error: diskError } = useStorageDisks(api);
  const { busy, error, act } = useAction();
  const [row, setRow] = useState<DiskRow | null>(null);
  useEffect(() => {
    if (disks) setRow({ key: 0, disk: disks[0]?.path ?? "", folder: "" });
  }, [disks]);
  return (
    <Dialog
      title="Add disk"
      steady
      close={close}
      busy={busy}
      dirty={Boolean(row?.folder)}
      error={diskError || error}
    >
      {!disks && !diskError && <Loading />}
      {disks && row && (
        <>
          <DiskFields api={api} disks={disks} row={row} change={setRow} disabled={busy} />
          <Button
            title="Add disk"
            primary
            busy={busy}
            disabled={!row.disk}
            action={() =>
              void act(async () => {
                await add_library_folder(
                  api,
                  { id: library.id },
                  { disk: row.disk, folder: row.folder },
                );
                await refresh();
                close();
              })
            }
          />
        </>
      )}
    </Dialog>
  );
}
