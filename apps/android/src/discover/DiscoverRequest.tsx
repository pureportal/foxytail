import { useState, type ReactNode } from "react";
import { Platform, TVFocusGuideView, View } from "react-native";
import {
  requestAudioOptions,
  type DiscoverRequestOptions,
  type DiscoverTitle,
  type DiscoverTitleState,
} from "@foxytail/features";
import { Button, Chip, Field, useStyles } from "../controls";
import { Disclosure } from "../Disclosure";
import { RequestVersions } from "../RequestVersions";
import { Text } from "../ThemedText";
import { SeasonChoices } from "./SeasonChoices";

type RequestProps = {
  model: DiscoverTitle;
  state: DiscoverTitleState;
  options: DiscoverRequestOptions;
};

function Choices({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={label} style={[styles.row, { gap: 6 }]}>
      <Text style={[styles.muted, { minWidth: 84 }]}>{label}</Text>
      {children}
    </View>
  );
}

function LanguageChoices({ model, state, options }: RequestProps) {
  const chosen = options.chosenLanguages;
  return (
    <Choices label="Languages">
      {options.languages.map(({ code, name, held }) => (
        <Chip
          key={code}
          title={name}
          selected={held || chosen.includes(code)}
          disabled={held || state.busy || options.requested}
          action={() =>
            model.chooseLanguages(
              chosen.includes(code) ? chosen.filter((value) => value !== code) : [...chosen, code],
            )
          }
        />
      ))}
    </Choices>
  );
}

function RequestTuning({ model, state }: Pick<RequestProps, "model" | "state">) {
  const styles = useStyles();
  return (
    <View style={{ alignSelf: "flex-start", minWidth: 240 }}>
      <Disclosure
        label="Options"
        summary={<Text style={[styles.label, { flex: 1 }]}>Options</Text>}
      >
        <Choices label="Audio">
          {requestAudioOptions.map(([code, name]) => (
            <Chip
              key={code}
              title={name}
              selected={state.audio === code}
              action={() => model.chooseAudio(code)}
            />
          ))}
        </Choices>
        {state.seasons.length === 1 && (
          <Field
            label="Single episode"
            placeholder="All"
            keyboardType="number-pad"
            maxLength={5}
            value={state.episode}
            onChangeText={(episode) => model.chooseEpisode(episode)}
          />
        )}
      </Disclosure>
    </View>
  );
}

export function DiscoverRequest({
  model,
  state,
  options,
  request,
  requestVersion,
  openRequests,
  openLibrary,
  children,
}: RequestProps & {
  request: () => void;
  requestVersion: (resolution: number) => void;
  openRequests: () => void;
  openLibrary: (() => void) | null;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [optionsHeight, setOptionsHeight] = useState(0);
  const choosing = options.requestable && !options.requested;
  const chosen = options.requestable && (choosing || state.requested);
  return (
    <View style={{ gap: 10 }}>
      {chosen && options.seasons.length > 0 && (
        <SeasonChoices
          seasons={options.seasons}
          chosen={state.seasons}
          disabled={state.busy || options.requested}
          onAll={() => model.chooseSeasons([])}
          onToggle={(season) => model.toggleSeason(season)}
        />
      )}
      {chosen && options.languages.length > 0 && (
        <LanguageChoices model={model} state={state} options={options} />
      )}
      <TVFocusGuideView autoFocus={Platform.isTV} style={styles.row}>
        {openLibrary && (
          <Button
            primary
            preferredFocus
            icon="library"
            title="Open in library"
            action={openLibrary}
          />
        )}
        {options.requestable && (
          <Button
            primary={!openLibrary && choosing}
            preferredFocus={!openLibrary}
            icon={choosing ? "plus" : "requests"}
            title={choosing ? options.label : "View request"}
            alternatives={chosen ? [options.label, "View request"] : []}
            busy={choosing && (state.busy || !state.acquisition)}
            disabled={choosing && !options.ready}
            action={choosing ? request : openRequests}
          />
        )}
        {children}
      </TVFocusGuideView>
      {((choosing && options.tunable) || options.versioned) && (
        <View
          onLayout={({ nativeEvent }) => setOptionsHeight(nativeEvent.layout.height)}
          style={{ minHeight: choosing ? undefined : optionsHeight }}
        >
          {options.versioned ? (
            <RequestVersions
              versions={state.item?.versions ?? []}
              skip={state.mainResolution ? [state.mainResolution] : []}
              busy={state.busy}
              request={requestVersion}
            />
          ) : (
            <RequestTuning model={model} state={state} />
          )}
        </View>
      )}
      {chosen && options.missing && <Text style={styles.muted}>{options.missing}</Text>}
    </View>
  );
}
