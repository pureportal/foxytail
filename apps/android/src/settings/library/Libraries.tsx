import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { catalog_libraries, type Api } from "@foxytail/sdk";
import type { Identity, Library } from "@foxytail/contracts";
import { isStandardLibrary, librarySections, startLibraryScan } from "@foxytail/features";
import { Button, listEndPadding, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { LibraryCard } from "./LibraryCard";
import { LibraryForm } from "./LibraryForm";
import { LibraryScanSchedule } from "./LibraryScanSchedule";
import { MetadataPolicy } from "./MetadataPolicy";
import { RemovedTitles } from "./RemovedTitles";
import { StandardLibraryCard } from "./StandardLibraryCard";
import type { Run } from "./actions";

export function LibrarySettings({
  api,
  identity,
  run,
}: {
  api: Api;
  identity: Identity;
  run: Run;
}) {
  const styles = useStyles();
  const [libraries, setLibraries] = useState<Library[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [metadataLibrary, setMetadataLibrary] = useState<Library | null>(null);
  const [scheduleLibrary, setScheduleLibrary] = useState<Library | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const [scanned, setScanned] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    setLibraries(await catalog_libraries(api));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  const scan = (all: Library[], library: Library) => {
    setScanning(library.id);
    setScanned(null);
    void run(async () => {
      try {
        await startLibraryScan(api, all, library);
        setScanned(library.id);
        await refresh();
      } finally {
        setScanning(null);
      }
    });
  };
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.row}>
        <Button title="Add library" icon="plus" primary action={() => setAdding(true)} />
      </View>
      {!libraries ? (
        <Text accessibilityRole="progressbar" style={styles.text}>
          Loading…
        </Text>
      ) : (
        libraries
          .filter((library) => !library.parent_id)
          .sort((left, right) => Number(isStandardLibrary(right)) - Number(isStandardLibrary(left)))
          .map((library) => {
            const props = {
              api,
              library,
              sections: librarySections(libraries, library),
              scanning: scanning === library.id,
              scanned: scanned === library.id,
              refresh,
              run,
              scan: () => scan(libraries, library),
              openMetadata: () => setMetadataLibrary(library),
              openSchedule: () => setScheduleLibrary(library),
            };
            return isStandardLibrary(library) ? (
              <StandardLibraryCard key={library.id} {...props} />
            ) : (
              <LibraryCard key={library.id} identity={identity} {...props} />
            );
          })
      )}
      {libraries && <RemovedTitles api={api} revision={libraries} run={run} />}
      {adding && <LibraryForm api={api} close={() => setAdding(false)} saved={refresh} />}
      {scheduleLibrary && (
        <LibraryScanSchedule
          api={api}
          library={scheduleLibrary}
          close={() => setScheduleLibrary(null)}
        />
      )}
      {metadataLibrary && (
        <MetadataPolicy
          api={api}
          library={metadataLibrary}
          close={() => setMetadataLibrary(null)}
        />
      )}
    </ScrollView>
  );
}
