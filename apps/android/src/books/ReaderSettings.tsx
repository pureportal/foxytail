import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { Check, Chip, ChipRow, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { ThemedModal } from "../ThemedModal";
import {
  readerMargins,
  readerSizes,
  readerSpacings,
  readerThemes,
  type ReaderMargins,
  type ReaderPreferences,
  type ReaderTheme,
} from "./readerPreferences";

function Row({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 2 }}>
      <Text style={styles.muted}>{label}</Text>
      <ChipRow>{children}</ChipRow>
    </View>
  );
}

const directions = [
  { id: "auto", label: "Book" },
  { id: "ltr", label: "Left to right" },
  { id: "rtl", label: "Right to left" },
] as const;

export function ReaderSettings({
  preferences,
  text,
  direction,
  editions,
  edition,
  update,
  choose,
  close,
}: {
  preferences: ReaderPreferences;
  text: boolean;
  direction: boolean;
  editions: { id: string; label: string }[];
  edition: string;
  update: (change: Partial<ReaderPreferences>) => void;
  choose: (edition: string) => void;
  close: () => void;
}) {
  const size = preferences.size;
  return (
    <ThemedModal title="Display" close={close}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 12 }}>
        {editions.length > 1 && (
          <Row label="Language">
            {editions.map((option) => (
              <Chip
                key={option.id}
                title={option.label}
                selected={option.id === edition}
                action={() => option.id !== edition && choose(option.id)}
              />
            ))}
          </Row>
        )}
        {text ? (
          <>
            <Row label="Theme">
              {(Object.keys(readerThemes) as ReaderTheme[]).map((theme) => (
                <Chip
                  key={theme}
                  title={readerThemes[theme].label}
                  selected={preferences.theme === theme}
                  action={() => update({ theme })}
                />
              ))}
            </Row>
            <Row label={`Size ${size}`}>
              <Chip
                title="A−"
                label="Smaller text"
                disabled={size <= readerSizes.minimum}
                action={() => update({ size: Math.max(readerSizes.minimum, size - 1) })}
              />
              <Chip
                title="A+"
                label="Larger text"
                disabled={size >= readerSizes.maximum}
                action={() => update({ size: Math.min(readerSizes.maximum, size + 1) })}
              />
            </Row>
            <Row label="Font">
              <Chip
                title="Serif"
                selected={preferences.font === "serif"}
                action={() => update({ font: "serif" })}
              />
              <Chip
                title="Sans"
                selected={preferences.font === "sans"}
                action={() => update({ font: "sans" })}
              />
            </Row>
            <Row label="Line spacing">
              {readerSpacings.map((spacing) => (
                <Chip
                  key={spacing}
                  title={String(spacing)}
                  selected={preferences.spacing === spacing}
                  action={() => update({ spacing })}
                />
              ))}
            </Row>
            <Row label="Margins">
              {(Object.keys(readerMargins) as ReaderMargins[]).map((margins) => (
                <Chip
                  key={margins}
                  title={readerMargins[margins].label}
                  selected={preferences.margins === margins}
                  action={() => update({ margins })}
                />
              ))}
            </Row>
            <Check
              label="Justify"
              value={preferences.justify}
              change={(justify) => update({ justify })}
            />
          </>
        ) : (
          direction && (
            <Row label="Page direction">
              {directions.map((option) => (
                <Chip
                  key={option.id}
                  title={option.label}
                  selected={preferences.direction === option.id}
                  action={() => update({ direction: option.id })}
                />
              ))}
            </Row>
          )
        )}
      </ScrollView>
    </ThemedModal>
  );
}
