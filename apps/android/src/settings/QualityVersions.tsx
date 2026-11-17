import { View } from "react-native";
import type { VersionChoice, WantedSettings } from "@foxytail/contracts";
import {
  fallbackWaits,
  resolutionLabel,
  versionCategories,
  versionResolutions,
  withVersion,
  withWanted,
} from "@foxytail/features";
import { Choice } from "../Choice";
import { useStyles } from "../controls";
import { Text } from "../ThemedText";

const resolutionOptions = versionResolutions.map((resolution) => ({
  id: String(resolution),
  label: resolutionLabel(resolution),
}));

const waitOptions = fallbackWaits.map(([hours, label]) => ({ id: String(hours), label }));

function VersionRow({
  label,
  choice,
  inherited,
  change,
}: {
  label: string;
  choice: VersionChoice;
  inherited: boolean | null;
  change: (choice: VersionChoice | null) => void;
}) {
  const styles = useStyles();
  const custom = inherited !== true;
  return (
    <View accessibilityLabel={label} style={{ gap: 2 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <Choice
          label="Wanted"
          value={custom ? String(choice.wanted) : ""}
          options={
            inherited === null
              ? resolutionOptions
              : [{ id: "", label: "Same as default" }, ...resolutionOptions]
          }
          change={(value) => change(value ? withWanted(choice, Number(value)) : null)}
        />
        {custom && (
          <>
            <Choice
              label="Lowest"
              value={String(choice.fallback)}
              options={versionResolutions
                .filter((resolution) => resolution <= choice.wanted)
                .map((resolution) => ({
                  id: String(resolution),
                  label: resolution === choice.wanted ? "No fallback" : resolutionLabel(resolution),
                }))}
              change={(value) => change({ ...choice, fallback: Number(value) })}
            />
            <Choice
              label="Wait for wanted"
              value={String(choice.fallback_after_hours)}
              options={waitOptions}
              disabled={choice.fallback === choice.wanted}
              change={(value) => change({ ...choice, fallback_after_hours: Number(value) })}
            />
          </>
        )}
      </View>
    </View>
  );
}

export function QualityVersions({
  draft,
  restricted,
  edit,
}: {
  draft: WantedSettings;
  restricted: boolean;
  edit: (value: WantedSettings) => void;
}) {
  const versions = draft.versions;
  return (
    <View style={{ gap: 10 }}>
      <VersionRow
        label="Default"
        choice={versions.default}
        inherited={null}
        change={(choice) =>
          choice && edit({ ...draft, versions: { ...versions, default: choice } })
        }
      />
      {versionCategories
        .filter((category) => restricted || !category.restricted)
        .map(({ id, label }) => (
          <VersionRow
            key={id}
            label={label}
            choice={versions[id] ?? versions.default}
            inherited={!versions[id]}
            change={(choice) => edit({ ...draft, versions: withVersion(versions, id, choice) })}
          />
        ))}
    </View>
  );
}
