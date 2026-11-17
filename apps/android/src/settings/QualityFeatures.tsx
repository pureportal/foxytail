import { View } from "react-native";
import type { ReleasePreferences } from "@foxytail/contracts";
import { featureDetails, movedFeature, toggledFeature } from "@foxytail/features";
import { Chip, IconButton, useStyles } from "../controls";
import { Text } from "../ThemedText";

export function YesNo({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 6 }}>
      {[true, false].map((option) => (
        <Chip
          key={String(option)}
          title={option ? "Yes" : "No"}
          label={`${label}: ${option ? "Yes" : "No"}`}
          selected={value === option}
          action={() => change(option)}
        />
      ))}
    </View>
  );
}

export function QualityFeatures({
  preferences,
  change,
}: {
  preferences: ReleasePreferences;
  change: (preferences: ReleasePreferences) => void;
}) {
  const styles = useStyles();
  const count = preferences.features.length;
  return (
    <View style={{ gap: 6 }}>
      {preferences.features.map((choice, position) => {
        const details = featureDetails[choice.feature];
        return (
          <View
            key={choice.feature}
            style={[styles.item, styles.row, { gap: 10, marginVertical: 0 }]}
          >
            <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
              <Text style={styles.label}>{details.label}</Text>
              <Text style={styles.muted}>{details.hint}</Text>
            </View>
            <YesNo
              label={details.label}
              value={choice.wanted}
              change={(wanted) => change(toggledFeature(preferences, choice.feature, wanted))}
            />
            <IconButton
              icon="arrowUp"
              label={`Move ${details.label} up, position ${position + 1} of ${count}`}
              disabled={position === 0}
              action={() => change(movedFeature(preferences, position, position - 1))}
            />
            <IconButton
              icon="arrowDown"
              label={`Move ${details.label} down, position ${position + 1} of ${count}`}
              disabled={position === count - 1}
              action={() => change(movedFeature(preferences, position, position + 1))}
            />
          </View>
        );
      })}
    </View>
  );
}
