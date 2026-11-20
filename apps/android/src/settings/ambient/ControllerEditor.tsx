import { useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import {
  ambientSegmentLabel,
  newSegment,
  type AmbientController,
  type AmbientSegment,
} from "@foxytail/features";
import { showDialog } from "../../ConfirmDialog";
import { Button, Chip, ChipRow, pageScroll, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { ThemedModal } from "../../ThemedModal";
import { FrameSetup } from "./FrameSetup";
import { LayoutPreview } from "./LayoutPreview";
import { SegmentFields } from "./SegmentFields";
import { highlightLeds } from "./ambientBridge";

const segmentLimit = 32;

export function ControllerEditor({
  controller,
  change,
  remove,
  close,
}: {
  controller: AmbientController;
  change: (controller: AmbientController) => void;
  remove: () => void;
  close: () => void;
}) {
  const styles = useStyles();
  const [selected, setSelected] = useState(0);
  const [framing, setFraming] = useState(false);
  const segment = controller.segments[selected];
  const start = segment?.start ?? 0;
  const count = segment?.count ?? 0;
  useEffect(() => {
    highlightLeds(controller.id, start, count);
    return () => highlightLeds(controller.id, 0, 0);
  }, [controller.id, start, count]);
  const changeSegment = (next: AmbientSegment) =>
    change({
      ...controller,
      segments: controller.segments.map((entry, index) => (index === selected ? next : entry)),
    });
  return (
    <ThemedModal title={controller.name} size="full" close={close}>
      <View style={{ flex: 1, flexDirection: Platform.isTV ? "row" : "column", gap: 32 }}>
        <View style={{ flex: Platform.isTV ? 1.1 : undefined, gap: 8 }}>
          <LayoutPreview controller={controller} selected={selected} />
          <Text style={styles.muted}>
            {[
              controller.host,
              `${controller.ledCount} LEDs`,
              controller.rgbw ? "RGBW" : "RGB",
            ].join(" · ")}
          </Text>
        </View>
        <ScrollView
          style={[{ flex: 1 }, pageScroll.style]}
          contentContainerStyle={[pageScroll.contentContainerStyle, styles.form]}
        >
          {controller.segments.length > 0 && (
            <ChipRow>
              {controller.segments.map((entry, index) => (
                <Chip
                  key={index}
                  title={ambientSegmentLabel(entry)}
                  selected={index === selected}
                  action={() => setSelected(index)}
                />
              ))}
            </ChipRow>
          )}
          {segment && (
            <SegmentFields
              key={selected}
              controller={controller}
              segment={segment}
              change={changeSegment}
              preferredFocus={!framing}
            />
          )}
          <View style={styles.row}>
            <Button title="Frame" icon="edit" action={() => setFraming(true)} />
            <Button
              title="Add segment"
              icon="plus"
              disabled={controller.segments.length >= segmentLimit}
              action={() => {
                change({
                  ...controller,
                  segments: [...controller.segments, newSegment(controller)],
                });
                setSelected(controller.segments.length);
              }}
            />
            {segment && (
              <Button
                title="Remove segment"
                icon="trash"
                destructive
                action={() => {
                  change({
                    ...controller,
                    segments: controller.segments.filter((_, index) => index !== selected),
                  });
                  setSelected(Math.max(0, selected - 1));
                }}
              />
            )}
          </View>
          <View style={styles.row}>
            <Button
              title="Remove controller"
              icon="trash"
              destructive
              action={() =>
                showDialog(`Remove ${controller.name}?`, undefined, [
                  { text: "Cancel", style: "cancel" },
                  { text: "Remove", style: "destructive", onPress: remove },
                ])
              }
            />
          </View>
        </ScrollView>
      </View>
      {framing && (
        <FrameSetup
          controller={controller}
          apply={(next) => {
            change(next);
            setSelected(0);
          }}
          close={() => setFraming(false)}
        />
      )}
    </ThemedModal>
  );
}
