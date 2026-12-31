import { useEffect, useState } from "react";
import { View } from "react-native";
import { allPages, list_disk_folders, type Api } from "@foxytail/sdk";
import { childFolder, parentFolder } from "@foxytail/features";
import { Button, IconButton, Input, useStyles } from "../../controls";
import { ErrorNotice } from "../../Notices";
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
  const [listing, setListing] = useState<{ nested: boolean; folders: string[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    allPages((query) => list_disk_folders(api, { disk, path: folder, ...query }))
      .then(
        (folders) => active && setListing({ nested: folder !== "", folders }),
        () => active && setError("Folders could not be read."),
      )
      .finally(() => active && setLoading(false));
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
      {open && listing && (
        <View style={{ gap: 4 }}>
          {listing.nested && (
            <Button
              title=".."
              icon="arrowUp"
              disabled={disabled || loading}
              action={() => change(parentFolder(folder))}
            />
          )}
          {listing.folders.map((entry) => (
            <Button
              key={entry}
              title={entry}
              disabled={disabled || loading}
              action={() => change(childFolder(folder, entry))}
            />
          ))}
          {listing.folders.length === 0 && <Text style={styles.muted}>No subfolders</Text>}
        </View>
      )}
      {open && error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
    </View>
  );
}
