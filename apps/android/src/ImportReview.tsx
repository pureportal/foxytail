import { showDialog } from "./ConfirmDialog";
import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import { AcquisitionImport } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { ActionRow, Button, Check, useStyles } from "./controls";
import { useBack } from "./useBack";
import { ImportReviewFile } from "./ImportReviewFile";

export function ImportReview({
  api,
  download,
  libraries,
  run,
  close,
  changed,
}: {
  api: Api;
  download: string;
  libraries: Library[];
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
  changed: () => Promise<void>;
}) {
  const styles = useStyles();
  const model = useMemo(() => new AcquisitionImport(api, download), [api, download]);
  useBack(close);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const destination = libraries.find((library) => library.id === state.review?.library_id);
  const [episodes, setEpisodes] = useState(false);
  const { review, busy } = state;
  useEffect(() => {
    void run(async () => {
      await model.load();
    });
    return () => model.clear();
  }, [model, run]);
  const header = (
    <View style={styles.form}>
      <View style={styles.row}>
        <Button preferredFocus icon="back" title="Close import review" action={close} />
      </View>
      <Text accessibilityRole="header" style={styles.heading}>
        {review?.title ?? "Import review"}
      </Text>
      <ActionRow>
        <Button
          icon="refresh"
          title="Refresh import review"
          disabled={busy}
          action={() =>
            void run(async () => {
              await model.load();
            })
          }
        />
        {review?.can_reinspect && (
          <Button
            title="Reinspect files"
            disabled={busy}
            action={() =>
              showDialog(
                "Reinspect files",
                "This discards the current approval and checks the source files again.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Reinspect files",
                    onPress: () =>
                      void run(async () => {
                        if (await model.reinspect()) {
                          await changed();
                          close();
                        }
                      }),
                  },
                ],
              )
            }
          />
        )}
      </ActionRow>
      {busy && !review && (
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          Loading import review...
        </Text>
      )}
      {review && (
        <>
          <View>
            <Text style={styles.text}>Import library</Text>
            <Text style={styles.text}>{destination?.name ?? "Unavailable"}</Text>
          </View>
          {!!review.episodes.length && (
            <View style={styles.row}>
              <Button title="Files" selected={!episodes} action={() => setEpisodes(false)} />
              <Button
                title="Requested episodes"
                selected={episodes}
                action={() => setEpisodes(true)}
              />
            </View>
          )}
        </>
      )}
    </View>
  );
  if (episodes && review)
    return (
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        data={review.episodes}
        keyExtractor={(episode) => `${episode.season}:${episode.episode}`}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <View style={styles.item}>
            <Text style={styles.text}>
              {review.episode_numbering === "season" ? `Season ${item.season}, ` : ""}Episode{" "}
              {item.episode}
              {item.title ? `: ${item.title}` : ""}
            </Text>
          </View>
        )}
      />
    );
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        style={{ flex: 1 }}
        data={review?.files ?? []}
        keyExtractor={(file) => String(file.file_index)}
        ListHeaderComponent={header}
        renderItem={({ item }) => {
          const draft = state.files.find((file) => file.index === item.file_index)!;
          return (
            <ImportReviewFile
              file={item}
              draft={draft}
              numbering={review?.episode_numbering ?? null}
              busy={busy}
              edit={(value) => model.edit(item.file_index, value)}
            />
          );
        }}
      />
      {review && (
        <View style={[styles.row, { justifyContent: "space-between", gap: 12, paddingTop: 12 }]}>
          <Check
            label="Confirm identity and coverage"
            value={state.confirmed}
            change={(value) => model.confirm(value)}
            disabled={busy}
          />
          <Button
            title="Confirm import"
            disabled={
              busy || !destination || !state.confirmed || !state.files.some((file) => file.selected)
            }
            action={() =>
              void run(async () => {
                if (await model.submit()) {
                  await changed();
                  close();
                }
              })
            }
          />
        </View>
      )}
    </View>
  );
}
