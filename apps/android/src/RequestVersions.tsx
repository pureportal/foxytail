import { View } from "react-native";
import type { DiscoverVersion } from "@foxytail/contracts";
import { extraResolutions, resolutionLabel } from "@foxytail/features";
import { Button } from "./controls";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export function RequestVersions({
  versions,
  skip,
  busy,
  preferredFocus = false,
  request,
}: {
  versions: readonly DiscoverVersion[];
  skip: readonly number[];
  busy: boolean;
  preferredFocus?: boolean;
  request: (resolution: number) => void;
}) {
  const palette = usePalette();
  const extra = extraResolutions(versions).filter((resolution) => !skip.includes(resolution));
  if (!extra.length && !versions.length) return null;
  return (
    <View
      accessibilityLabel="Versions"
      style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}
    >
      {versions.map((version) => (
        <View
          key={version.resolution}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 4 }}
        >
          {version.held && <Icon name="check" size={14} color={palette.accent} />}
          <Text style={[textStyles.label, { color: palette.text }]}>
            {version.held
              ? resolutionLabel(version.resolution)
              : `${resolutionLabel(version.resolution)} requested`}
          </Text>
        </View>
      ))}
      {extra.map((resolution, index) => (
        <Button
          key={resolution}
          preferredFocus={preferredFocus && index === 0}
          title={`Request in ${resolutionLabel(resolution)}`}
          busy={busy}
          action={() => request(resolution)}
        />
      ))}
    </View>
  );
}
