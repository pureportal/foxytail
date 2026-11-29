import { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import {
  ambientBrightnessSteps,
  ambientModes,
  ambientSmoothingLevels,
  type AmbientController,
  type AmbientSettings as Settings,
} from "@foxytail/features";
import { Button, Check, pageScroll, useStyles } from "../../controls";
import { Icon } from "../../Icon";
import { Text } from "../../ThemedText";
import { useTheme } from "../../ThemeProvider";
import { usePalette } from "../../palette";
import { textStyles } from "../../typography";
import { OptionStepper } from "../../Stepper";
import { AddController } from "./AddController";
import { ControllerEditor } from "./ControllerEditor";
import { useDeviceSettings } from "../../deviceSettingsContext";
import {
  readAmbientSettings,
  requestScreenCapture,
  saveAmbientSettings,
  screenCapturing,
} from "./ambientBridge";

const brightnessOptions = ambientBrightnessSteps.map((step) => ({ id: step, label: `${step}%` }));
const smoothingOptions = ambientSmoothingLevels.map((level) => ({
  id: level.value,
  label: level.label,
}));

function ControllerRow({ controller, open }: { controller: AmbientController; open: () => void }) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={controller.name}
      onPress={open}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        maxWidth: 720,
        minHeight: 56,
        paddingHorizontal: 14,
        borderRadius: themeMetrics(theme).radius,
        borderWidth: 1,
        borderColor: palette.hairline,
        backgroundColor: focused || pressed ? palette.surfaceHover : palette.surface,
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineOffset: 2,
      })}
    >
      <Icon name="lightbulb" size={20} color={palette.accent} />
      <View style={{ flex: 1 }}>
        <Text style={[textStyles.label, { color: palette.text }]}>{controller.name}</Text>
        <Text style={[textStyles.small, { color: palette.muted }]}>
          {`${controller.host} · ${controller.ledCount} LEDs`}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={palette.muted} />
    </Pressable>
  );
}

export function AmbientFields({
  settings,
  change,
}: {
  settings: Settings;
  change: (settings: Settings) => void;
}) {
  return (
    <>
      <Check
        label="Ambient light"
        value={settings.enabled}
        change={(enabled) => change({ ...settings, enabled })}
        preferredFocus
      />
      <OptionStepper
        label="Source"
        value={settings.mode}
        options={ambientModes}
        change={(mode) => change({ ...settings, mode })}
      />
      <OptionStepper
        label="Brightness"
        value={settings.brightness}
        options={brightnessOptions}
        change={(brightness) => change({ ...settings, brightness })}
      />
      <OptionStepper
        label="Smoothing"
        value={settings.smoothingMs}
        options={smoothingOptions}
        change={(smoothingMs) => change({ ...settings, smoothingMs })}
      />
      <Check
        label="Ignore black bars"
        value={settings.blackBars}
        change={(blackBars) => change({ ...settings, blackBars })}
      />
    </>
  );
}

export function AmbientSettings({ run }: { run: (work: () => Promise<void>) => Promise<void> }) {
  const styles = useStyles();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [capturing, setCapturing] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const refreshCapture = useCallback(
    () => void run(async () => setCapturing(await screenCapturing())),
    [run],
  );
  const askCapture = () => void run(async () => setCapturing(await requestScreenCapture()));
  const sync = useDeviceSettings();
  useEffect(
    () => sync?.subscribe(() => void run(async () => setSettings(await readAmbientSettings()))),
    [run, sync],
  );
  useEffect(() => {
    void run(async () => setSettings(await readAmbientSettings()));
    refreshCapture();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshCapture();
    });
    return () => subscription.remove();
  }, [run, refreshCapture]);
  if (!settings) return null;
  const change = (next: Settings) => {
    setSettings(next);
    void run(async () => {
      await saveAmbientSettings(next);
      await sync?.sync();
    });
  };
  const changeController = (next: AmbientController) =>
    change({
      ...settings,
      controllers: settings.controllers.map((entry) => (entry.id === next.id ? next : entry)),
    });
  const edited = settings.controllers.find((controller) => controller.id === editing);
  return (
    <ScrollView
      style={pageScroll.style}
      contentContainerStyle={[pageScroll.contentContainerStyle, styles.form, { maxWidth: 760 }]}
    >
      <AmbientFields
        settings={settings}
        change={(next) => {
          change(next);
          if (next.mode === "screen" && settings.mode !== "screen" && !capturing) askCapture();
        }}
      />
      {settings.enabled && settings.mode === "screen" && !capturing && (
        <View style={styles.row}>
          <Button title="Allow screen capture" primary action={askCapture} />
        </View>
      )}
      <Text accessibilityRole="header" style={[styles.section, { marginTop: 12 }]}>
        Controllers
      </Text>
      {settings.controllers.map((controller) => (
        <ControllerRow
          key={controller.id}
          controller={controller}
          open={() => setEditing(controller.id)}
        />
      ))}
      <View style={styles.row}>
        <Button title="Add controller" icon="plus" action={() => setAdding(true)} />
      </View>
      {adding && (
        <AddController
          existing={settings.controllers.map((controller) => controller.host)}
          add={(controller) => {
            change({ ...settings, controllers: [...settings.controllers, controller] });
            setAdding(false);
            setEditing(controller.id);
          }}
          close={() => setAdding(false)}
        />
      )}
      {edited && (
        <ControllerEditor
          controller={edited}
          change={changeController}
          remove={() => {
            setEditing(null);
            change({
              ...settings,
              controllers: settings.controllers.filter((entry) => entry.id !== edited.id),
            });
          }}
          close={() => setEditing(null)}
        />
      )}
    </ScrollView>
  );
}
