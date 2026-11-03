import { useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { themes, defaultTheme, parseTheme, serializeTheme, type Theme } from "@foxytail/design";
import { Button, Check, Input, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { Choice } from "./Choice";
import { useTheme } from "./ThemeProvider";
import { ThemePreset } from "./ThemePreset";
import { ThemedModal } from "./ThemedModal";

export function Appearance() {
  const { theme, pending, error, update } = useTheme();
  const styles = useStyles();
  const controlsDisabled = pending && !Platform.isTV;
  const [source, setSource] = useState("");
  const [editing, setEditing] = useState<"import" | "export" | null>(null);
  const [invalid, setInvalid] = useState("");
  const layout = (change: Partial<Theme["layout"]>) =>
    void update((current) => ({ ...current, layout: { ...current.layout, ...change } }));
  function applyTheme() {
    try {
      const imported = parseTheme(source);
      setInvalid("");
      void update(imported).then((saved) => {
        if (saved) setEditing(null);
      });
    } catch (error) {
      setInvalid(error instanceof Error ? error.message : "Check the theme JSON and try again.");
    }
  }
  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={{ fontWeight: "600", marginTop: 8 }}>
        Theme
      </Text>
      <View style={styles.row}>
        {themes.map((preset) => (
          <ThemePreset key={preset.name} preset={preset} />
        ))}
      </View>
      <Choice
        label="Navigation"
        value={theme.layout.navigation}
        disabled={controlsDisabled}
        options={[
          { id: "sidebar", label: "Sidebar" },
          { id: "top", label: "Top bar" },
        ]}
        change={(navigation) => layout({ navigation: navigation as Theme["layout"]["navigation"] })}
      />
      <Choice
        label="Density"
        value={theme.layout.density}
        disabled={controlsDisabled}
        options={[
          { id: "comfortable", label: "Comfortable" },
          { id: "compact", label: "Compact" },
        ]}
        change={(density) => layout({ density: density as Theme["layout"]["density"] })}
      />
      <Choice
        label="Poster size"
        value={theme.layout.posters}
        disabled={controlsDisabled}
        options={[
          { id: "small", label: "Small" },
          { id: "medium", label: "Medium" },
          { id: "large", label: "Large" },
        ]}
        change={(posters) => layout({ posters: posters as Theme["layout"]["posters"] })}
      />
      <Choice
        label="Corners"
        value={theme.layout.corners}
        disabled={controlsDisabled}
        options={[
          { id: "soft", label: "Soft" },
          { id: "square", label: "Square" },
        ]}
        change={(corners) => layout({ corners: corners as Theme["layout"]["corners"] })}
      />
      <Check
        label="Show backdrops"
        value={theme.layout.backdrops}
        disabled={controlsDisabled}
        change={(backdrops) => layout({ backdrops })}
      />
      <Check
        label="Reduce motion"
        value={theme.layout.motion === "reduced"}
        disabled={controlsDisabled}
        change={(reduced) => layout({ motion: reduced ? "reduced" : "system" })}
      />
      <View style={styles.row}>
        <Button
          title="Import theme"
          disabled={controlsDisabled}
          action={() => {
            setSource("");
            setInvalid("");
            setEditing("import");
          }}
        />
        <Button
          title="Export theme"
          disabled={controlsDisabled}
          action={() => {
            setSource(serializeTheme(theme));
            setInvalid("");
            setEditing("export");
          }}
        />
        <Button
          title="Reset appearance"
          disabled={controlsDisabled}
          action={() => void update(defaultTheme)}
        />
      </View>
      {editing && (
        <ThemedModal title="Theme JSON" close={() => setEditing(null)}>
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.form}
          >
            <Input
              accessibilityLabel="Theme JSON"
              autoFocus={editing === "import"}
              multiline
              maxLength={16384}
              value={source}
              editable={!pending}
              onChangeText={setSource}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType={Platform.isTV ? "done" : undefined}
              submitBehavior={Platform.isTV ? "blurAndSubmit" : "newline"}
              onSubmitEditing={Platform.isTV ? applyTheme : undefined}
              style={{
                minHeight: 160,
                maxHeight: 320,
                textAlignVertical: "top",
                fontFamily: "monospace",
              }}
            />
            {(invalid || error) && (
              <Text accessibilityRole="alert" style={styles.error}>
                {invalid || error}
              </Text>
            )}
          </ScrollView>
          <Button title="Apply theme" disabled={controlsDisabled} action={applyTheme} />
        </ThemedModal>
      )}
      {!editing && error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </ScrollView>
  );
}
