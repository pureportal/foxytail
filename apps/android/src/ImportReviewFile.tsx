import { Text } from "./ThemedText";
import { View } from "react-native";
import type { AcquisitionImport } from "@foxytail/features";
import type { ImportReview } from "@foxytail/contracts";
import { Check, Field, useStyles } from "./controls";

type FileDraft = ReturnType<AcquisitionImport["getSnapshot"]>["files"][number];

export function ImportReviewFile({
  file,
  draft,
  numbering,
  busy,
  edit,
}: {
  file: ImportReview["files"][number];
  draft: FileDraft;
  numbering: ImportReview["episode_numbering"];
  busy: boolean;
  edit: (value: Partial<Omit<FileDraft, "index">>) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.item}>
      <Check
        label={file.path}
        value={draft.selected}
        disabled={busy}
        change={(selected) => edit({ selected })}
      />
      {file.claims.title && <Text style={styles.text}>{file.claims.title}</Text>}
      <Text style={styles.text}>{file.claims.duration.toFixed(1)} seconds</Text>
      {draft.members &&
        draft.members.map((member, index) => (
          <Check
            key={`${member.season}:${member.number}`}
            label={`Season ${member.season}, Episode ${member.number}`}
            value={member.selected}
            disabled={busy || !draft.selected}
            change={(selected) =>
              edit({
                members: draft.members!.map((entry, i) =>
                  i === index ? { ...entry, selected } : entry,
                ),
              })
            }
          />
        ))}
      {!draft.members && numbering === "season" && (
        <Field
          label="Season"
          accessibilityLabel={`${file.path} season`}
          keyboardType="number-pad"
          value={draft.season}
          maxLength={4}
          editable={!busy && draft.selected}
          onChangeText={(season) => edit({ season })}
        />
      )}
      {!draft.members && numbering && (
        <View>
          <Field
            label={numbering === "absolute" ? "Absolute episodes" : "Episodes"}
            accessibilityLabel={`${file.path} episodes`}
            value={draft.episodes}
            editable={!busy && draft.selected}
            maxLength={1000}
            autoCorrect={false}
            autoCapitalize="none"
            onChangeText={(episodes) => edit({ episodes })}
          />
          <Text style={styles.text}>Separate episode numbers with commas.</Text>
        </View>
      )}
      {!!file.subtitles.length && (
        <View>
          {file.subtitles.map((subtitle) => (
            <Text key={subtitle.path} style={styles.text}>
              {subtitle.path}
            </Text>
          ))}
        </View>
      )}
      {file.metadata_files?.map((metadata) => (
        <Text key={metadata.path} style={styles.text}>
          {metadata.path}
        </Text>
      ))}
    </View>
  );
}
