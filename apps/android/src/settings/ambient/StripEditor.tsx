import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  ambientFrame,
  ambientPanel,
  defaultPanel,
  frameSegments,
  layoutRuns,
  message,
  panelSegments,
  proportionalFrame,
  type AmbientController,
  type AmbientSegment,
} from "@foxytail/features";
import { Button, Field, pageScroll, useStyles } from "../../controls";
import { OptionStepper } from "../../Stepper";
import { Text } from "../../ThemedText";
import { ThemedModal } from "../../ThemedModal";
import { inspectWled } from "./ambientBridge";
import { FrameFields } from "./FrameFields";
import { PanelFields } from "./PanelFields";
import { StripPicture } from "./StripPicture";
import { useStripPaint } from "./useStripPaint";

const shapes = [
  { id: "frame", label: "Around the screen" },
  { id: "panel", label: "Panel" },
] as const;

function AddressField({
  controller,
  change,
}: {
  controller: AmbientController;
  change: (controller: AmbientController) => void;
}) {
  const styles = useStyles();
  const [host, setHost] = useState(controller.host);
  const [error, setError] = useState(" ");
  const commit = async () => {
    const next = host.trim();
    if (!next || next === controller.host) return setHost(controller.host);
    setError(" ");
    try {
      const { ledCount, rgbw } = await inspectWled(next);
      change({ ...controller, host: next, ledCount, rgbw });
    } catch (failure) {
      setError(message(failure));
    }
  };
  return (
    <>
      <Field
        label="IP address"
        value={host}
        onChangeText={setHost}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        onEndEditing={() => void commit()}
      />
      <Text accessibilityLiveRegion="polite" style={styles.error}>
        {error}
      </Text>
    </>
  );
}

export function StripEditor({
  controller,
  change,
  guide,
  close,
}: {
  controller: AmbientController;
  change: (controller: AmbientController) => void;
  guide: () => void;
  close: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState(controller.name);
  const { segments, ledCount } = controller;
  const panel = ambientPanel(segments);
  const frame = ambientFrame(segments);
  const runs = useCallback(() => layoutRuns(segments), [segments]);
  useStripPaint(controller.id, runs);
  const arrange = (next: AmbientSegment[]) => change({ ...controller, segments: next });
  return (
    <ThemedModal title={controller.name} size="full" close={close}>
      <View style={{ flex: 1, flexDirection: "row", gap: 32 }}>
        <View style={{ flex: 1.1, gap: 16, alignItems: "center" }}>
          <StripPicture
            segments={segments}
            start={frame?.start}
            pick={frame ? (start) => arrange(frameSegments({ ...frame, start })) : undefined}
          />
          {!panel && (
            <Button
              title="Set up with the lights"
              icon="lightbulb"
              preferredFocus={!frame}
              action={guide}
            />
          )}
        </View>
        <ScrollView
          style={[{ flex: 1 }, pageScroll.style]}
          contentContainerStyle={[pageScroll.contentContainerStyle, styles.form]}
        >
          <OptionStepper
            label="Shape"
            value={panel ? "panel" : "frame"}
            options={shapes}
            preferredFocus={panel !== null || frame !== null}
            change={(shape) =>
              arrange(
                shape === "panel"
                  ? panelSegments(defaultPanel(ledCount))
                  : frameSegments(proportionalFrame(ledCount)),
              )
            }
          />
          {panel && <PanelFields panel={panel} change={(next) => arrange(panelSegments(next))} />}
          {frame && (
            <FrameFields
              ledCount={ledCount}
              frame={frame}
              change={(next) => arrange(frameSegments(next))}
            />
          )}
          <Field
            label="Name"
            value={name}
            maxLength={80}
            onChangeText={setName}
            onEndEditing={() => {
              const next = name.trim() || controller.host;
              setName(next);
              if (next !== controller.name) change({ ...controller, name: next });
            }}
          />
          <AddressField controller={controller} change={change} />
        </ScrollView>
      </View>
    </ThemedModal>
  );
}
