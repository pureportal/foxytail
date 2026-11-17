import { useState } from "react";
import { View } from "react-native";
import { catalog_remove_library_folder } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { libraryKindLabels, libraryKindSummary, type LibraryKind } from "@foxytail/features";
import { Button, useStyles } from "../../controls";
import { AddFolder } from "./LibraryForm";
import { LibraryFolderRow } from "./LibraryFolderRow";
import { LibraryFooter, LibraryHeader, type LibraryCardProps } from "./LibraryControls";

export function LibraryCard(props: LibraryCardProps & { identity: Identity }) {
  const { api, identity, library, sections, refresh, run } = props;
  const styles = useStyles();
  const [adding, setAdding] = useState(false);
  const folders = sections.flatMap((section) => section.folders);
  return (
    <View style={styles.item}>
      <LibraryHeader
        {...props}
        summary={libraryKindSummary({
          kinds: [...new Set(sections.flatMap((section) => section.kinds))],
        })}
      />
      <View>
        {folders.map((folder) => (
          <LibraryFolderRow
            key={folder.id}
            path={folder.path}
            folder={folder}
            kind={libraryKindLabels[folder.kind as LibraryKind] ?? folder.kind}
            remove={
              folders.length > 1
                ? () =>
                    void run(async () => {
                      await catalog_remove_library_folder(api, {
                        id: library.id,
                        folder_id: folder.id,
                      });
                      await refresh();
                    })
                : undefined
            }
          />
        ))}
      </View>
      <LibraryFooter {...props}>
        <Button title="Add folder" icon="plus" action={() => setAdding(true)} />
      </LibraryFooter>
      {adding && (
        <AddFolder
          api={api}
          identity={identity}
          library={library}
          refresh={refresh}
          close={() => setAdding(false)}
        />
      )}
    </View>
  );
}
