import { useState } from "react";
import { View } from "react-native";
import { catalog_remove_library_folder } from "@foxytail/sdk";
import { libraryRoots, sectionLabels } from "@foxytail/features";
import { Button, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { AddDisk } from "./LibraryForm";
import { LibraryFolderRow } from "./LibraryFolderRow";
import { LibraryFooter, LibraryHeader, type LibraryCardProps } from "./LibraryControls";

export function StandardLibraryCard(props: LibraryCardProps) {
  const { api, library, sections, refresh, run } = props;
  const styles = useStyles();
  const [adding, setAdding] = useState(false);
  const roots = libraryRoots(sections);
  return (
    <View style={styles.item}>
      <LibraryHeader {...props} />
      <View>
        {roots.map((root) => (
          <LibraryFolderRow
            key={root.path}
            path={root.path}
            folder={root.folder}
            remove={
              roots.length > 1
                ? () =>
                    void run(async () => {
                      await catalog_remove_library_folder(api, {
                        id: library.id,
                        folder_id: root.folder.id,
                      });
                      await refresh();
                    })
                : undefined
            }
          >
            <Text style={styles.muted}>
              {root.sections
                .map((folder) => folder.section && sectionLabels[folder.section])
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </LibraryFolderRow>
        ))}
      </View>
      <LibraryFooter {...props}>
        <Button title="Add disk" icon="plus" action={() => setAdding(true)} />
      </LibraryFooter>
      {adding && (
        <AddDisk api={api} library={library} refresh={refresh} close={() => setAdding(false)} />
      )}
    </View>
  );
}
