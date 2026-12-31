import { useEffect, useState, useSyncExternalStore } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { ChoiceKind } from "@foxytail/contracts";
import {
  collectionChoiceIcon,
  collectionChoiceLabel,
  collectionTargetKey,
  watchlistTarget,
  type Collections,
} from "@foxytail/features";
import { Button, LoadFailed, Loading, SearchField } from "./controls";
import { MediaPoster, usePosterWidth } from "./MediaPoster";
import { Tabs } from "./PageHeading";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

const kindLabels: Record<ChoiceKind, string> = {
  movie: "Movies",
  series: "Series",
  music: "Music",
  book: "Books",
  adult: "Videos",
};

export function CollectionPicker({
  api,
  model,
  run,
  kinds,
  watchlist,
  close,
}: {
  api: Api;
  model: Collections;
  run: (work: () => Promise<void>) => Promise<void>;
  kinds: ChoiceKind[];
  watchlist: boolean;
  close: () => void;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [query, setQuery] = useState(state.query);
  const posterWidth = usePosterWidth();
  const disabled = state.busy || state.loading;
  const kind = kinds.includes(state.choiceKind) ? state.choiceKind : kinds[0]!;
  useEffect(() => {
    const current = model.getSnapshot();
    if (current.choicesRequested && query === current.query && kind === current.choiceKind) return;
    const timer = setTimeout(
      () => void run(() => model.search(query, kind)),
      current.choicesRequested && kind === current.choiceKind ? 400 : 0,
    );
    return () => clearTimeout(timer);
  }, [query, kind, model, run]);
  return (
    <ThemedModal title={watchlist ? "Add titles" : "Add items"} close={close} size="wide" steady>
      {kinds.length > 1 && (
        <Tabs
          options={kinds.map((value) => [value, kindLabels[value]] as const)}
          value={kind}
          change={(value) => void run(() => model.search(query, value))}
        />
      )}
      <SearchField
        accessibilityLabel="Search titles"
        style={{ maxWidth: 480 }}
        value={query}
        maxLength={200}
        onChangeText={setQuery}
        returnKeyType="search"
        onSubmitEditing={() => void run(() => model.search(query, kind))}
      />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexDirection: "row", flexWrap: "wrap" }}
      >
        {state.choices.map((choice) => {
          const target = watchlistTarget(choice.target);
          const added = watchlist
            ? choice.watchlisted
            : state.entries.some(
                (entry) =>
                  collectionTargetKey(entry.choice.target) === collectionTargetKey(choice.target),
              );
          const label = collectionChoiceLabel(choice);
          const icon = collectionChoiceIcon(choice);
          return (
            <MediaPoster
              key={collectionTargetKey(choice.target)}
              api={api}
              artwork={choice.artwork}
              icon={icon}
              shape={icon === "music" ? "square" : "poster"}
              title={choice.title}
              meta={choice.year ? String(choice.year) : undefined}
              width={posterWidth}
              accessibilityLabel={
                added ? (watchlist ? `Remove ${label}` : `${label} added`) : `Add ${label}`
              }
              selected={added}
              disabled={disabled || (added && !watchlist)}
              open={() =>
                void run(() =>
                  watchlist && target
                    ? model.watch(target, !added)
                    : model.edit({ type: "add", target: choice.target }),
                )
              }
            />
          );
        })}
        <View style={{ width: "100%" }}>
          {(state.loading || !state.choicesRequested) && !state.choices.length && (
            <Loading label="Loading titles" />
          )}
          {!disabled && state.choicesRequested && !state.choices.length && state.failed && (
            <LoadFailed retry={() => void run(() => model.search(query, kind))} />
          )}
          {!disabled && state.choicesRequested && !state.choices.length && !state.failed && (
            <Text>No matching titles</Text>
          )}
          {state.choiceCursor && (
            <Button
              title="More titles"
              disabled={disabled}
              action={() => void run(() => model.more("choices"))}
            />
          )}
        </View>
      </ScrollView>
    </ThemedModal>
  );
}
