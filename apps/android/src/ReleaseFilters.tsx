import { View } from "react-native";
import {
  isVideoKind,
  musicFormats,
  resolutionLabel,
  versionResolutions,
  type ReleaseSearchDraft,
} from "@foxytail/features";
import { Choice } from "./Choice";
import { useStyles } from "./controls";

const resolutionOptions = [
  { id: "", label: "As wanted" },
  ...versionResolutions.map((resolution) => ({
    id: String(resolution),
    label: resolutionLabel(resolution),
  })),
];

export function ReleaseFilters({
  value,
  change,
  disabled,
  kind,
}: {
  value: ReleaseSearchDraft;
  change: (value: ReleaseSearchDraft) => void;
  disabled: boolean;
  kind: string;
}) {
  const styles = useStyles();
  if (!isVideoKind(kind) && kind !== "music") return null;
  return (
    <View style={styles.form}>
      {isVideoKind(kind) ? (
        <Choice
          label="Resolution"
          value={value.resolution}
          options={resolutionOptions}
          disabled={disabled}
          change={(resolution) => change({ ...value, resolution })}
        />
      ) : (
        <Choice
          label="Format"
          value={value.format}
          options={musicFormats}
          disabled={disabled}
          change={(format) =>
            change({ ...value, format: musicFormats.find((item) => item.id === format)!.id })
          }
        />
      )}
    </View>
  );
}
