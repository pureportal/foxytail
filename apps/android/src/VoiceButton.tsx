import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { Dictation, type DictationState } from "@foxytail/features";
import { useStyles } from "./controls";
import { Icon } from "./Icon";
import { usePalette } from "./palette";
import { nativeSpeechRecorder } from "./speechRecorder";

const labels = { idle: "Speak", listening: "Stop listening", transcribing: "Transcribing" };

export function useDictation(api: Api, onHeard: (text: string) => void) {
  const level = useRef(new Animated.Value(0)).current;
  const heard = useRef(onHeard);
  heard.current = onHeard;
  const dictation = useMemo(
    () =>
      new Dictation(
        api,
        nativeSpeechRecorder((value) => level.setValue(value)),
        (text) => heard.current(text),
      ),
    [api, level],
  );
  const state = useSyncExternalStore(dictation.subscribe, dictation.getSnapshot);
  useEffect(() => () => dictation.cancel(), [dictation]);
  return { dictation, state, level };
}

export function VoiceButton({
  dictation,
  state,
  level,
  disabled,
}: {
  dictation: Dictation;
  state: DictationState;
  level: Animated.Value;
  disabled: boolean;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { phase } = state;
  const listening = phase === "listening";
  const blocked = (disabled && phase === "idle") || phase === "transcribing";
  const size = styles.button.minHeight;
  return (
    <View style={{ width: size, height: size, margin: 4 }}>
      {listening && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: size / 2,
              backgroundColor: palette.accent,
              opacity: level.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.4] }),
              transform: [
                { scale: level.interpolate({ inputRange: [0, 1], outputRange: [1.1, 1.6] }) },
              ],
            },
          ]}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={labels[phase]}
        accessibilityState={{
          disabled: Platform.isTV ? undefined : blocked,
          selected: listening,
          busy: phase === "transcribing",
        }}
        disabled={!Platform.isTV && blocked}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => {
          if (!blocked) dictation.toggle();
        }}
        style={({ pressed }) => [
          styles.button,
          styles.iconOnly,
          { margin: 0 },
          focused && styles.focused,
          listening && styles.primary,
          listening && { paddingHorizontal: 0 },
          focused && listening && styles.primaryFocused,
          pressed && styles.pressed,
          blocked && styles.disabled,
        ]}
      >
        {phase === "transcribing" ? (
          <ActivityIndicator size="small" color={palette.text} />
        ) : (
          <Icon
            name={listening ? "stop" : "microphone"}
            size={18}
            color={listening ? palette.onAccent : palette.text}
          />
        )}
      </Pressable>
    </View>
  );
}
