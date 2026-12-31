import { ErrorNotice } from "./Notices";
import { Text } from "./ThemedText";
import { useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import {
  type ManualRequestDraft,
  type ManualRequestKind,
  type ManualEpisodeNumbering,
  type ManualRequestExtent,
} from "@foxytail/features";
import { Button, Field, useStyles } from "./controls";
import { Choice } from "./Choice";

export function ManualRequestForm({
  model,
  run,
  created,
}: {
  model: ManualRequestDraft;
  run: (work: () => Promise<void>) => Promise<void>;
  created: () => Promise<void>;
}) {
  const styles = useStyles();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [submission, setSubmission] = useState(0);
  const episodic = state.kind === "series" || state.kind === "anime";
  const seasonal = state.kind === "series" || state.numbering === "season";
  return (
    <View style={styles.form}>
      <Field
        key={submission}
        label="Title"
        value={state.title}
        maxLength={300}
        editable={!state.busy}
        onChangeText={(value) => model.setTitle(value)}
      />
      <View style={styles.row}>
        <Choice
          label="Type"
          value={state.kind}
          disabled={state.busy}
          change={(value) => model.setKind(value as ManualRequestKind)}
          options={[
            { id: "movie", label: "Movie" },
            { id: "series", label: "Series" },
            { id: "anime", label: "Anime" },
            { id: "music", label: "Album" },
          ]}
        />
        {state.kind === "anime" && (
          <Choice
            label="Numbering"
            value={state.numbering}
            disabled={state.busy}
            change={(value) => model.setNumbering(value as ManualEpisodeNumbering)}
            options={[
              { id: "absolute", label: "Absolute" },
              { id: "season", label: "Season" },
            ]}
          />
        )}
        {episodic && seasonal && (
          <Choice
            label="Scope"
            value={state.extent}
            disabled={state.busy}
            change={(value) => model.setExtent(value as ManualRequestExtent)}
            options={[
              { id: "episode", label: "Episode" },
              { id: "season", label: "Season" },
            ]}
          />
        )}
      </View>
      {episodic && (
        <>
          {seasonal && (
            <Field
              label="Season"
              value={state.season}
              maxLength={4}
              keyboardType="number-pad"
              editable={!state.busy}
              onChangeText={(value) => model.setSeason(value)}
            />
          )}
          {seasonal && state.extent === "season" ? (
            <>
              <Field
                label="Episodes"
                value={state.episodes}
                maxLength={60000}
                editable={!state.busy}
                onChangeText={(value) => model.setEpisodes(value)}
              />
              <Text style={styles.text}>Numbers or ranges, such as 1-12, 14.</Text>
            </>
          ) : (
            <Field
              label="Episode"
              value={state.episode}
              maxLength={5}
              keyboardType="number-pad"
              editable={!state.busy}
              onChangeText={(value) => model.setEpisode(value)}
            />
          )}
        </>
      )}
      {!!state.error && <ErrorNotice message={state.error} />}
      <View style={[styles.row, { gap: 12 }]}>
        <Button
          primary
          title="Request"
          disabled={!state.canSubmit && !state.busy}
          busy={state.busy}
          action={() =>
            void run(async () => {
              if (await model.submit()) {
                setSubmission((value) => value + 1);
                await created();
              }
            })
          }
        />
        {!!state.scopeError && (
          <Text accessibilityRole="alert" style={[styles.error, { flex: 1 }]}>
            {state.scopeError}
          </Text>
        )}
      </View>
    </View>
  );
}
