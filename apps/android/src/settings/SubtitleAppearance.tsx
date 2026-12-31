import { Linking, View } from "react-native";
import { Choice } from "../Choice";
import { Button, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { subtitleSizes, type PlaybackPreferences } from "../playbackPreferences";

const captionColors: Record<PlaybackPreferences["subtitleColor"], string> = {
  white: "#fff",
  yellow: "#ffeb3b",
  cyan: "#7fe7ff",
  green: "#9dff9d",
};

const positions: {
  id: PlaybackPreferences["subtitlePosition"];
  label: string;
}[] = [
  { id: "bottom", label: "Bottom" },
  { id: "middle", label: "Middle" },
  { id: "top", label: "Top" },
];

const styleOptions: { id: PlaybackPreferences["subtitleStyle"]; label: string }[] = [
  { id: "outline", label: "Outline" },
  { id: "shadow", label: "Shadow" },
  { id: "box", label: "Background" },
  { id: "system", label: "System" },
];

const colors: { id: PlaybackPreferences["subtitleColor"]; label: string }[] = [
  { id: "white", label: "White" },
  { id: "yellow", label: "Yellow" },
  { id: "cyan", label: "Cyan" },
  { id: "green", label: "Green" },
];

const fonts: { id: PlaybackPreferences["subtitleFont"]; label: string }[] = [
  { id: "sans-serif", label: "Sans serif" },
  { id: "serif", label: "Serif" },
  { id: "monospace", label: "Monospace" },
];

const previewJustify = {
  bottom: "flex-end",
  middle: "center",
  top: "flex-start",
} as const;

function Preview({ preferences }: { preferences: PlaybackPreferences }) {
  const box = preferences.subtitleStyle === "box";
  const outline = preferences.subtitleStyle === "outline";
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        height: 120,
        borderRadius: 8,
        backgroundColor: "#202020",
        padding: 12,
        alignItems: "center",
        justifyContent: previewJustify[preferences.subtitlePosition],
      }}
    >
      <Text
        style={{
          color: captionColors[preferences.subtitleColor],
          fontFamily: preferences.subtitleFont,
          fontSize: (18 * preferences.subtitleSize) / 100,
          lineHeight: (24 * preferences.subtitleSize) / 100,
          backgroundColor: box ? "#000c" : "transparent",
          paddingHorizontal: box ? 4 : 0,
          textShadowColor: box ? "transparent" : "#000",
          textShadowOffset: { width: 0, height: outline ? 0 : 2 },
          textShadowRadius: outline ? 2 : 4,
        }}
      >
        The quick brown fox
      </Text>
    </View>
  );
}

export function SubtitleAppearance({
  preferences,
  change,
  run,
  local = true,
  systemStyle = true,
}: {
  preferences: PlaybackPreferences;
  change: (preferences: PlaybackPreferences) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  local?: boolean;
  systemStyle?: boolean;
}) {
  const styles = useStyles();
  const system = preferences.subtitleStyle === "system";
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={styles.section}>
        Subtitle style
      </Text>
      <Choice
        label="Style"
        value={preferences.subtitleStyle}
        options={
          systemStyle ? styleOptions : styleOptions.filter((option) => option.id !== "system")
        }
        change={(subtitleStyle) => change({ ...preferences, subtitleStyle })}
      />
      <Choice
        label="Position"
        value={preferences.subtitlePosition}
        options={positions}
        change={(subtitlePosition) => change({ ...preferences, subtitlePosition })}
      />
      {!system && <Preview preferences={preferences} />}
      {!system && (
        <Choice
          label="Size"
          value={String(preferences.subtitleSize)}
          options={subtitleSizes.map((size) => ({
            id: String(size),
            label: `${size}%`,
          }))}
          change={(value) =>
            change({
              ...preferences,
              subtitleSize: Number(value) as PlaybackPreferences["subtitleSize"],
            })
          }
        />
      )}
      {!system && (
        <Choice
          label="Color"
          value={preferences.subtitleColor}
          options={colors}
          change={(subtitleColor) => change({ ...preferences, subtitleColor })}
        />
      )}
      {!system && (
        <Choice
          label="Font"
          value={preferences.subtitleFont}
          options={fonts}
          change={(subtitleFont) => change({ ...preferences, subtitleFont })}
        />
      )}
      {system && local && (
        <View style={styles.row}>
          <Button
            title="System caption settings"
            icon="chevronRight"
            action={() =>
              void run(() => Linking.sendIntent("android.settings.CAPTIONING_SETTINGS"))
            }
          />
        </View>
      )}
    </View>
  );
}
