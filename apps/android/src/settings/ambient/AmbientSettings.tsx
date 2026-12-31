import { useCallback, useEffect, useState } from "react";
import { AppState, ScrollView, View } from "react-native";
import {
  ambientBrightnessSteps,
  ambientModes,
  ambientSmoothingLevels,
  type AmbientController,
  type AmbientSettings as Settings,
} from "@foxytail/features";
import { showDialog } from "../../ConfirmDialog";
import { Button, Check, pageScroll, useStyles } from "../../controls";
import { useDeviceSettings } from "../../deviceSettingsContext";
import { OptionStepper } from "../../Stepper";
import { Text } from "../../ThemedText";
import { AddStrip } from "./AddStrip";
import {
  readAmbientSettings,
  requestScreenCapture,
  saveAmbientSettings,
  screenCapturing,
  testAmbient,
} from "./ambientBridge";
import { StripEditor } from "./StripEditor";
import { StripGuide } from "./StripGuide";
import { StripRow } from "./StripRow";

type Task = { kind: "add" } | { kind: "edit"; id: string } | { kind: "guide"; id: string };

const brightnessOptions = ambientBrightnessSteps.map((step) => ({ id: step, label: `${step}%` }));
const smoothingOptions = ambientSmoothingLevels.map((level) => ({
  id: level.value,
  label: level.label,
}));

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
        label="Light up for"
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
  const [task, setTask] = useState<Task | null>(null);
  const sync = useDeviceSettings();
  const load = useCallback(
    () => void run(async () => setSettings(await readAmbientSettings())),
    [run],
  );
  const refreshCapture = useCallback(
    () => void run(async () => setCapturing(await screenCapturing())),
    [run],
  );
  const askCapture = () => void run(async () => setCapturing(await requestScreenCapture()));
  useEffect(() => sync?.subscribe(load), [load, sync]);
  useEffect(() => {
    load();
    refreshCapture();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshCapture();
    });
    return () => subscription.remove();
  }, [load, refreshCapture]);
  if (!settings) return null;
  const { controllers } = settings;
  const change = (next: Settings) => {
    setSettings(next);
    void run(async () => {
      await saveAmbientSettings(next);
      await sync?.sync();
    });
  };
  const changeStrip = (next: AmbientController) =>
    change({
      ...settings,
      controllers: controllers.map((entry) => (entry.id === next.id ? next : entry)),
    });
  const remove = (controller: AmbientController) =>
    showDialog(`Remove ${controller.name}?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          change({
            ...settings,
            controllers: controllers.filter((entry) => entry.id !== controller.id),
          }),
      },
    ]);
  const test = () =>
    void run(async () => {
      await testAmbient();
      setSettings(await readAmbientSettings());
      await sync?.sync();
    });
  const close = () => setTask(null);
  const strip =
    task?.kind === "edit" || task?.kind === "guide"
      ? controllers.find((controller) => controller.id === task.id)
      : undefined;
  return (
    <ScrollView
      style={pageScroll.style}
      contentContainerStyle={[pageScroll.contentContainerStyle, styles.form, { maxWidth: 760 }]}
    >
      {controllers.length > 0 && (
        <AmbientFields
          settings={settings}
          change={(next) => {
            change(next);
            if (next.mode === "screen" && settings.mode !== "screen" && !capturing) askCapture();
          }}
        />
      )}

      <Text accessibilityRole="header" style={[styles.section, { marginTop: 12 }]}>
        LED strips
      </Text>
      {controllers.map((controller) => (
        <StripRow
          key={controller.id}
          controller={controller}
          edit={() => setTask({ kind: "edit", id: controller.id })}
          guide={() => setTask({ kind: "guide", id: controller.id })}
          remove={() => remove(controller)}
        />
      ))}
      <View style={styles.row}>
        <Button
          title="Add strip"
          icon="plus"
          primary={controllers.length === 0}
          preferredFocus={controllers.length === 0}
          action={() => setTask({ kind: "add" })}
        />
        {controllers.length > 0 && <Button title="Test" icon="play" action={test} />}
        {controllers.length > 0 && settings.enabled && settings.mode === "screen" && !capturing && (
          <Button title="Allow screen capture" primary action={askCapture} />
        )}
      </View>
      {task?.kind === "add" && (
        <AddStrip
          existing={controllers.map((controller) => controller.host)}
          add={(controller) => {
            change({
              ...settings,
              controllers: [
                ...controllers.filter((entry) => entry.id !== controller.id),
                controller,
              ],
            });
            const panel = controller.segments.some((segment) => segment.area.kind === "grid");
            setTask({ kind: panel ? "edit" : "guide", id: controller.id });
          }}
          close={close}
        />
      )}
      {strip && task?.kind === "guide" && (
        <StripGuide
          controller={strip}
          finish={(segments) => {
            changeStrip({ ...strip, segments });
            close();
          }}
          close={close}
        />
      )}
      {strip && task?.kind === "edit" && (
        <StripEditor
          controller={strip}
          change={changeStrip}
          guide={() => setTask({ kind: "guide", id: strip.id })}
          close={close}
        />
      )}
    </ScrollView>
  );
}
