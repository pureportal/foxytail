import { useEffect, useState } from "react";
import { View } from "react-native";
import { allPages, list_disk_folders, type Api } from "@foxytail/sdk";
import { childFolder, parentFolder } from "@foxytail/features";
import { Button, IconButton, Input, useStyles } from "../../controls";
import { Text } from "../../ThemedText";

export function FolderField({
  api,
  disk,
  folder,
  change,
  disabled,
}: {
  api: Api;
  disk: string;
  folder: string;
  change: (folder: string) => void;
  disabled: boolean;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [folders, setFolders] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setFolders(null);
    setError("");
    allPages((query) => list_disk_folders(api, { disk, path: folder, ...query })).then(
      (found) => active && setFolders(found),
      () => active && setError("Folders could not be read."),
    );
    return () => {
      active = false;
    };
  }, [api, disk, folder, open]);
  return (
    <View style={{ flexGrow: 1, minWidth: 160, gap: 6 }}>
      <View style={[styles.row, { gap: 8 }]}>
        <Input
          value={folder}
          onChangeText={change}
          placeholder="Folder on disk"
          accessibilityLabel="Folder on disk"
          maxLength={1024}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!disabled}
          style={{ flexGrow: 1, minWidth: 120 }}
        />
        <IconButton
          icon="library"
          label="Browse folders"
          active={open}
          disabled={disabled}
          action={() => setOpen(!open)}
        />
      </View>
      {open && (
        <View style={{ gap: 4 }}>
          {folder !== "" && (
            <Button
              title=".."
              icon="arrowUp"
              disabled={disabled}
              action={() => change(parentFolder(folder))}
            />
          )}
          {folders?.map((entry) => (
            <Button
              key={entry}
              title={entry}
              disabled={disabled}
              action={() => change(childFolder(folder, entry))}
            />
          ))}
          {folders?.length === 0 && <Text style={styles.muted}>No subfolders</Text>}
          {error !== "" && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
