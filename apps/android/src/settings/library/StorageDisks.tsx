import { View } from "react-native";
import type { BalanceDisk } from "@foxytail/contracts";
import {
  displayPath,
  formatBytes,
  libraryKindLabels,
  percentLabel,
  usedShare,
  type LibraryKind,
} from "@foxytail/features";
import { useStyles } from "../../controls";
import { usePalette } from "../../palette";
import { Text } from "../../ThemedText";
import { UsageBar } from "./UsageBar";

export function StorageDisks({ disks }: { disks: BalanceDisk[] }) {
  const styles = useStyles();
  const palette = usePalette();
  if (!disks.length) return <Text style={styles.muted}>No library folders are online.</Text>;
  return (
    <View style={{ gap: 8 }}>
      {disks.map((disk) => {
        const used = usedShare(disk.totalBytes, disk.freeBytes);
        const name = displayPath(disk.mount);
        const target = disk.targetUsed ?? null;
        return (
          <View key={disk.mount} style={[styles.item, { gap: 6 }]}>
            <View style={[styles.row, { justifyContent: "space-between", gap: 8 }]}>
              <Text style={[styles.label, { flexShrink: 1 }]}>{name}</Text>
              <Text style={styles.text}>{percentLabel(used)}</Text>
            </View>
            <UsageBar value={used} target={target} label={`${name} used`} />
            <Text style={styles.muted}>
              {`${formatBytes(disk.freeBytes) ?? "0 MB"} free of ${formatBytes(disk.totalBytes)}`}
              {target !== null && ` · target ${percentLabel(target)}`}
            </Text>
            {disk.folders.map((folder) => {
              const kind = libraryKindLabels[folder.kind as LibraryKind] ?? folder.kind;
              return (
                <View
                  key={folder.id}
                  style={{
                    gap: 2,
                    paddingTop: 6,
                    borderTopWidth: 1,
                    borderColor: palette.hairline,
                    opacity: folder.balanced ? 1 : 0.55,
                  }}
                >
                  <Text style={styles.text}>
                    {folder.libraryName}
                    {kind.toLowerCase() !== folder.libraryName.toLowerCase() && (
                      <Text style={styles.muted}>{` · ${kind}`}</Text>
                    )}
                  </Text>
                  <Text style={styles.muted}>{displayPath(folder.path)}</Text>
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}
