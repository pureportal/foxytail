import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import type { ArtworkKind, ArtworkRef, components } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { themeMetrics } from "@foxytail/design";
import {
  artworkGallerySource,
  chooseArtworkImage,
  loadArtworkCandidates,
  removeArtworkImage,
  type ArtworkCandidates,
  type ArtworkVariant,
} from "@foxytail/features";
import { Button, useStyles } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { artworkFill } from "./ArtworkImage";

type Selection = components["schemas"]["ArtworkSelection"];

function Candidate({
  api,
  file,
  variant,
  label,
  disabled,
  choose,
}: {
  api: Api;
  file: string;
  variant: ArtworkVariant;
  label: string;
  disabled: boolean;
  choose: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const width = variant === "poster" ? (Platform.isTV ? 120 : 96) : Platform.isTV ? 220 : 170;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={choose}
      style={({ pressed }) => [
        {
          width,
          height: variant === "poster" ? width * 1.5 : (width * 9) / 16,
          overflow: "hidden",
          borderRadius: themeMetrics(theme).radius,
          backgroundColor: palette.raised,
        },
        focused && styles.focused,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <DiscoverImage
        api={api}
        file={file}
        size={variant === "poster" ? "w342" : "w780"}
        style={artworkFill}
      />
    </Pressable>
  );
}

export function ArtworkImages({
  api,
  kind,
  id,
  selection,
  disabled,
  run,
  onChange,
}: {
  api: Api;
  kind: ArtworkKind;
  id: string;
  selection: Selection;
  disabled: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef) => Promise<void>;
}) {
  const styles = useStyles();
  const source = artworkGallerySource(selection);
  const [browsing, setBrowsing] = useState<ArtworkVariant | null>(null);
  const [candidates, setCandidates] = useState<ArtworkCandidates | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = disabled || busy;
  const change = (work: () => Promise<ArtworkRef>) =>
    void run(async () => {
      setBusy(true);
      try {
        await onChange(await work());
      } finally {
        setBusy(false);
      }
    });
  const browse = (variant: ArtworkVariant) => {
    setBrowsing(browsing === variant ? null : variant);
    if (!candidates && source)
      void run(async () => setCandidates(await loadArtworkCandidates(api, kind, id, source)));
  };
  const shown =
    browsing && candidates ? candidates[browsing === "poster" ? "posters" : "backdrops"] : [];
  if (!source && !selection.artwork?.backdrop_fingerprint) return null;
  return (
    <View style={styles.form}>
      <View style={styles.row}>
        {source && (
          <>
            <Button
              title="Posters"
              selected={browsing === "poster"}
              disabled={locked}
              action={() => browse("poster")}
            />
            {selection.artwork && (
              <Button
                title="Backdrops"
                selected={browsing === "backdrop"}
                disabled={locked}
                action={() => browse("backdrop")}
              />
            )}
          </>
        )}
        {selection.artwork?.backdrop_fingerprint && (
          <Button
            title="Remove backdrop"
            disabled={locked}
            action={() => change(() => removeArtworkImage(api, kind, id))}
          />
        )}
      </View>
      {browsing && !candidates && <Text style={styles.text}>Loading images…</Text>}
      {browsing && candidates && !shown.length && (
        <Text style={styles.text}>No {browsing}s from the provider</Text>
      )}
      {shown.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {shown.map((candidate) => (
            <Candidate
              key={candidate.file}
              api={api}
              file={candidate.file}
              variant={browsing!}
              label={`Use ${browsing} ${candidate.width}×${candidate.height}`}
              disabled={locked}
              choose={() =>
                change(() => chooseArtworkImage(api, kind, id, browsing!, source!, candidate.file))
              }
            />
          ))}
        </View>
      )}
    </View>
  );
}
