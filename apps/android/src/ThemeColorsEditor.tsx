import { useState } from "react";
import { View } from "react-native";
import { contrastIssues, contrastRatio, type Palette, type Theme } from "@foxytail/design";
import { Button, Input, useStyles } from "./controls";
import { Choice } from "./Choice";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";

const labels: Record<keyof Palette, string> = {
  background: "Background",
  surface: "Surface",
  raised: "Raised surface",
  text: "Text",
  muted: "Secondary text",
  accent: "Accent",
  border: "Control border",
  danger: "Error",
  success: "Success",
  warning: "Warning",
};

const hex = /^#[0-9a-f]{6}$/i;

export function ThemeColorsEditor() {
  const { theme, pending, update } = useTheme();
  const styles = useStyles();
  const [draft, setDraft] = useState<Theme>(theme);
  const malformed = (Object.keys(labels) as (keyof Palette)[]).find(
    (key) => !hex.test(draft.colors[key]),
  );
  const issue = malformed ? null : contrastIssues(draft.colors)[0];
  return (
    <View style={{ gap: 10 }}>
      <Input
        accessibilityLabel="Theme name"
        placeholder="Theme name"
        maxLength={60}
        value={draft.name}
        onChangeText={(name) => setDraft({ ...draft, name })}
      />
      <Choice
        label="Color scheme"
        value={draft.mode}
        options={[
          { id: "dark", label: "Dark" },
          { id: "light", label: "Light" },
        ]}
        change={(mode) => setDraft({ ...draft, mode })}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(Object.keys(labels) as (keyof Palette)[]).map((key) => (
          <View key={key} style={{ flexBasis: 150, flexGrow: 1, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: hex.test(draft.colors[key]) ? draft.colors[key] : "transparent",
                }}
              />
              <Text style={styles.muted}>{labels[key]}</Text>
            </View>
            <Input
              accessibilityLabel={labels[key]}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={7}
              value={draft.colors[key]}
              onChangeText={(value) =>
                setDraft({ ...draft, colors: { ...draft.colors, [key]: value.trim() } })
              }
            />
          </View>
        ))}
      </View>
      <View style={[styles.row, { flexWrap: "nowrap", gap: 12, minHeight: 60 }]}>
        <Button
          title="Apply colors"
          disabled={pending || Boolean(malformed || issue) || !draft.name.trim()}
          action={() =>
            void update((current) => ({
              ...current,
              name: draft.name.trim(),
              mode: draft.mode,
              colors: { ...draft.colors },
            }))
          }
        />
        {(malformed || issue) && (
          <Text
            accessibilityRole="alert"
            style={[styles.muted, { flex: 1, color: theme.colors.danger }]}
          >
            {malformed
              ? `${labels[malformed]} needs a six-digit hex color like #1a2b3c.`
              : `${labels[issue!.foreground]} on ${labels[issue!.background].toLowerCase()} is ${contrastRatio(
                  draft.colors[issue!.foreground],
                  draft.colors[issue!.background],
                ).toFixed(1)}:1. Use at least 4.5:1.`}
          </Text>
        )}
      </View>
    </View>
  );
}
