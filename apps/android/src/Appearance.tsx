import { ratingGroupLabels, ratingSourceLabel, type RatingGroup } from "@foxytail/features";
import { useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import {
  defaultTheme,
  parseTheme,
  posterRatings,
  serializeTheme,
  themeRanges,
  themeSteps,
  themes,
  type Range,
  type Theme,
} from "@foxytail/design";
import { Button, Check, Input, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { Choice } from "./Choice";
import { useTheme } from "./ThemeProvider";
import { ThemePreset } from "./ThemePreset";
import { ThemedModal } from "./ThemedModal";
import { AppearancePreview } from "./AppearancePreview";
import { message } from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { useDocumentPicking } from "./useDocumentPicking";
import { AccentSwatches } from "./AccentSwatches";
import { ThemeColorsEditor } from "./ThemeColorsEditor";

function stepOptions(steps: readonly (readonly [string, number])[], value: number) {
  const options = steps.map(([label, step]) => ({ id: String(step), label }));
  return steps.some(([, step]) => step === value)
    ? options
    : [...options, { id: String(value), label: "Custom" }];
}

function rangeOptions({ min, max, step }: Range, unit: string) {
  const options: { id: string; label: string }[] = [];
  for (let value = min; value <= max; value += step)
    options.push({ id: String(value), label: `${value}${unit}` });
  return options;
}

export function Appearance() {
  const { theme, pending, error, update } = useTheme();
  const styles = useStyles();
  const disabled = pending && !Platform.isTV;
  const [source, setSource] = useState("");
  const [editing, setEditing] = useState<"import" | "export" | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [invalid, setInvalid] = useState("");
  const documents = useDocumentPicking();
  const transfer = (work: () => Promise<void>) =>
    void work().then(
      () => setInvalid(""),
      (failure: unknown) => setInvalid(message(failure)),
    );
  const layout = (change: Partial<Theme["layout"]>) =>
    void update((current) => ({ ...current, layout: { ...current.layout, ...change } }));
  const typography = (change: Partial<Theme["typography"]>) =>
    void update((current) => ({ ...current, typography: { ...current.typography, ...change } }));
  function applyTheme() {
    try {
      const imported = parseTheme(source);
      setInvalid("");
      void update(imported).then((saved) => {
        if (saved) setEditing(null);
      });
    } catch (failure) {
      setInvalid(
        failure instanceof Error ? failure.message : "Check the theme JSON and try again.",
      );
    }
  }
  const heading = (title: string) => (
    <Text accessibilityRole="header" style={{ fontWeight: "700", marginTop: 12 }}>
      {title}
    </Text>
  );
  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <AppearancePreview />
      {heading("Theme")}
      <View style={styles.row}>
        {themes.map((preset) => (
          <ThemePreset key={preset.name} preset={preset} />
        ))}
      </View>
      <AccentSwatches />
      {heading("Text")}
      <Choice
        label="Size"
        value={String(theme.typography.scale)}
        disabled={disabled}
        options={stepOptions(themeSteps.scale, theme.typography.scale)}
        change={(scale) => typography({ scale: Number(scale) })}
      />
      <Choice
        label="Font"
        value={theme.typography.family}
        disabled={disabled}
        options={[
          { id: "sans", label: "Sans" },
          { id: "serif", label: "Serif" },
        ]}
        change={(family) => typography({ family })}
      />
      {heading("Layout")}
      <Choice
        label="Navigation"
        value={theme.layout.navigation}
        disabled={disabled}
        options={[
          { id: "sidebar", label: "Sidebar" },
          { id: "top", label: "Top bar" },
        ]}
        change={(navigation) => layout({ navigation })}
      />
      <Choice
        label="Spacing"
        value={String(theme.layout.spacing)}
        disabled={disabled}
        options={stepOptions(themeSteps.spacing, theme.layout.spacing)}
        change={(spacing) => layout({ spacing: Number(spacing) })}
      />
      <Choice
        label="Posters"
        value={String(theme.layout.posterWidth)}
        disabled={disabled}
        options={stepOptions(themeSteps.posterWidth, theme.layout.posterWidth)}
        change={(posterWidth) => layout({ posterWidth: Number(posterWidth) })}
      />
      <Choice
        label="Corners"
        value={String(theme.layout.radius)}
        disabled={disabled}
        options={stepOptions(themeSteps.radius, theme.layout.radius)}
        change={(radius) => layout({ radius: Number(radius) })}
      />
      <Choice
        label="Ratings on posters"
        value={theme.layout.rating}
        disabled={disabled}
        options={posterRatings.map((rating) => ({
          id: rating,
          label:
            rating === "off"
              ? "Off"
              : (ratingGroupLabels[rating as RatingGroup] ?? ratingSourceLabel(rating)),
        }))}
        change={(rating) => layout({ rating })}
      />
      <Check
        label="Backdrops"
        value={theme.layout.backdrops}
        disabled={disabled}
        change={(backdrops) => layout({ backdrops })}
      />
      <Check
        label="Reduce motion"
        value={theme.layout.motion === "reduced"}
        disabled={disabled}
        change={(reduced) => layout({ motion: reduced ? "reduced" : "system" })}
      />
      <Check label="Advanced" value={advanced} change={setAdvanced} />
      {advanced && (
        <View style={{ gap: 8 }}>
          <Choice
            label="Text size"
            value={String(theme.typography.scale)}
            disabled={disabled}
            options={rangeOptions(themeRanges.scale, "%")}
            change={(scale) => typography({ scale: Number(scale) })}
          />
          <Choice
            label="Spacing"
            value={String(theme.layout.spacing)}
            disabled={disabled}
            options={rangeOptions(themeRanges.spacing, "%")}
            change={(spacing) => layout({ spacing: Number(spacing) })}
          />
          <Choice
            label="Corner radius"
            value={String(theme.layout.radius)}
            disabled={disabled}
            options={rangeOptions(themeRanges.radius, " px")}
            change={(radius) => layout({ radius: Number(radius) })}
          />
          <Choice
            label="Poster width"
            value={String(theme.layout.posterWidth)}
            disabled={disabled}
            options={rangeOptions(themeRanges.posterWidth, " px")}
            change={(posterWidth) => layout({ posterWidth: Number(posterWidth) })}
          />
          <ThemeColorsEditor key={JSON.stringify([theme.name, theme.mode, theme.colors])} />
          <View style={styles.row}>
            <Button
              title="Import theme"
              disabled={disabled}
              action={() => {
                setSource("");
                setInvalid("");
                setEditing("import");
              }}
            />
            <Button
              title="Export theme"
              disabled={disabled}
              action={() => {
                setSource(serializeTheme(theme));
                setInvalid("");
                setEditing("export");
              }}
            />
            <Button
              destructive
              title="Reset appearance"
              disabled={disabled}
              action={() => void update(defaultTheme)}
            />
          </View>
        </View>
      )}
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
          <View style={styles.row}>
            <Button title="Apply theme" disabled={disabled} action={applyTheme} />
            {editing === "import" && documents && (
              <Button
                title="Load file"
                disabled={disabled}
                action={() =>
                  transfer(async () => {
                    const loaded = await Media.pickTextDocument();
                    if (loaded !== null) setSource(loaded);
                  })
                }
              />
            )}
            {editing === "export" && (
              <Button title="Copy" action={() => transfer(() => Media.copyText(source))} />
            )}
          </View>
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
