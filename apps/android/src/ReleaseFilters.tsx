import { View } from "react-native";
import { releaseFormats, type ReleasePolicyDraft } from "@foxytail/features";
import { Choice } from "./Choice";
import { Field, useStyles } from "./controls";

export function ReleaseFilters({
  value,
  change,
  disabled,
}: {
  value: ReleasePolicyDraft;
  change: (value: ReleasePolicyDraft) => void;
  disabled: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.form}>
      <Choice
        label="Format"
        value={value.format}
        options={releaseFormats}
        disabled={disabled}
        change={(format) =>
          change({ ...value, format: releaseFormats.find((item) => item.id === format)!.id })
        }
      />
      <View style={styles.row}>
        {(
          [
            ["minSize", "Minimum size (MiB)"],
            ["maxSize", "Maximum size (MiB)"],
            ["language", "Language"],
            ["required", "Required words"],
            ["excluded", "Excluded words"],
            ["groups", "Preferred groups"],
          ] as const
        ).map(([key, label]) => (
          <Field
            key={key}
            label={label}
            value={value[key]}
            editable={!disabled}
            maxLength={key === "language" ? 80 : 2000}
            keyboardType={key === "minSize" || key === "maxSize" ? "decimal-pad" : "default"}
            onChangeText={(text) => change({ ...value, [key]: text })}
          />
        ))}
      </View>
    </View>
  );
}
