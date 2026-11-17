import type { ReactNode } from "react";
import { View } from "react-native";
import type { LibraryFolder } from "@foxytail/contracts";
import { displayPath, folderCapacity, folderUsage } from "@foxytail/features";
import { IconButton, useStyles } from "../../controls";
import { usePalette } from "../../palette";
import { Text } from "../../ThemedText";
import { UsageBar } from "./UsageBar";

export function LibraryFolderRow({
  path,
  folder,
  kind,
  remove,
  children,
}: {
  path: string;
  folder: LibraryFolder;
  kind?: string;
  remove?: () => void;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const usage = folderUsage(folder);
  const capacity = folderCapacity(folder);
  const shown = displayPath(path);
  return (
    <View
      style={{
        gap: 6,
        paddingVertical: 8,
        borderTopWidth: 1,
        borderColor: palette.hairline,
        opacity: folder.available ? 1 : 0.6,
      }}
    >
      <View style={[styles.row, { gap: 8 }]}>
        <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
          {kind && <Text style={styles.muted}>{kind}</Text>}
          <Text style={styles.text}>{shown}</Text>
        </View>
        {remove && <IconButton icon="close" label={`Remove ${shown}`} action={remove} />}
      </View>
      {usage !== null && <UsageBar value={usage} label={`${shown} used`} levels />}
      {capacity && (
        <Text style={[styles.muted, !folder.available && { color: palette.warning }]}>
          {capacity}
        </Text>
      )}
      {children}
    </View>
  );
}
