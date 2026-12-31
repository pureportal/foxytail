import { useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from "react-native";
import type { ArtworkKind, ArtworkRef, components } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { themeMetrics } from "@foxytail/design";
import {
  artworkGallerySource,
  candidateLanguages,
  chooseArtworkImage,
  filterCandidates,
  languageName,
  loadArtworkCandidates,
  removeArtworkImage,
  uploadArtworkImage,
  type ArtworkCandidate,
  type ArtworkCandidates,
  type ArtworkVariant,
} from "@foxytail/features";
import { Button, Chip, ChipRow, focusInset, IconButton, Loading, useStyles } from "../controls";
import { DiscoverImage } from "../DiscoverImage";
import { Icon } from "../Icon";
import { Text } from "../ThemedText";
import { ThemedModal } from "../ThemedModal";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { ArtworkImage, artworkFill } from "../ArtworkImage";
import Media from "../specs/NativeMedia";

type Selection = components["schemas"]["ArtworkSelection"];

const variantLabels: Record<ArtworkVariant, string> = { poster: "Poster", backdrop: "Backdrop" };
const deviceLanguage = (Intl.DateTimeFormat().resolvedOptions().locale || "en")
  .slice(0, 2)
  .toLowerCase();

function frame(variant: ArtworkVariant) {
  const width = variant === "poster" ? (Platform.isTV ? 120 : 96) : Platform.isTV ? 220 : 170;
  return { width, height: variant === "poster" ? width * 1.5 : (width * 9) / 16 };
}

function Slot({
  api,
  variant,
  label,
  artwork,
  busy,
  disabled,
  gallery,
  browse,
  upload,
  remove,
  children,
}: {
  api: Api;
  variant: ArtworkVariant;
  label: string;
  artwork: ArtworkRef | null;
  busy: boolean;
  disabled: boolean;
  gallery: boolean;
  browse: () => void;
  upload?: () => void;
  remove?: () => void;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const shown = variant === "backdrop" ? artwork?.backdropFingerprint : artwork?.fingerprint;
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <View
        style={{
          ...frame(variant),
          overflow: "hidden",
          borderRadius: themeMetrics(theme).radius,
          backgroundColor: palette.raised,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {shown && artwork ? (
          <ArtworkImage
            key={shown}
            api={api}
            artwork={artwork}
            variant={variant}
            style={artworkFill}
          />
        ) : (
          <Icon name={variant === "backdrop" ? "movies" : "palette"} color={palette.muted} />
        )}
        {busy && (
          <View style={[artworkFill, { alignItems: "center", justifyContent: "center" }]}>
            <ActivityIndicator color={palette.text} />
          </View>
        )}
      </View>
      <View style={{ gap: 4, flexShrink: 1 }}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.row}>
          {gallery && (
            <Button
              icon="discover"
              title="Browse"
              label={`Browse ${label.toLowerCase()} choices`}
              disabled={disabled}
              action={browse}
            />
          )}
          {upload && (
            <Button
              title="Upload"
              label={`Upload ${label.toLowerCase()}`}
              disabled={disabled}
              action={upload}
            />
          )}
          {remove && (
            <IconButton
              icon="trash"
              label={`Remove ${label.toLowerCase()}`}
              hidden={!shown}
              disabled={disabled}
              action={remove}
            />
          )}
        </View>
        {children}
      </View>
    </View>
  );
}

function Candidate({
  api,
  candidate,
  variant,
  busy,
  disabled,
  choose,
}: {
  api: Api;
  candidate: ArtworkCandidate;
  variant: ArtworkVariant;
  busy: boolean;
  disabled: boolean;
  choose: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const language = candidate.language
    ? ` (${languageName(candidate.language) || candidate.language})`
    : "";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Use ${variant} ${candidate.width}×${candidate.height}${language}`}
      accessibilityState={{ disabled: Platform.isTV ? undefined : disabled, busy }}
      disabled={!Platform.isTV && disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled) choose();
      }}
      style={({ pressed }) => [
        {
          ...frame(variant),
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
        file={candidate.file}
        size={variant === "poster" ? "w342" : "w780"}
        style={artworkFill}
      />
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: 6,
          paddingVertical: 2,
          backgroundColor: palette.scrim,
        }}
      >
        <Text style={styles.muted}>
          {candidate.width}×{candidate.height}
          {candidate.language ? ` ${candidate.language.toUpperCase()}` : ""}
        </Text>
      </View>
      {busy && (
        <View style={[artworkFill, { alignItems: "center", justifyContent: "center" }]}>
          <ActivityIndicator color={palette.text} />
        </View>
      )}
    </Pressable>
  );
}

function Gallery({
  api,
  variant,
  candidates,
  choosing,
  disabled,
  choose,
}: {
  api: Api;
  variant: ArtworkVariant;
  candidates: ArtworkCandidates;
  choosing: string | null;
  disabled: boolean;
  choose: (file: string) => void;
}) {
  const styles = useStyles();
  const all = variant === "poster" ? candidates.posters : candidates.backdrops;
  const languages = candidateLanguages(all, deviceLanguage);
  const [language, setLanguage] = useState<string | null>(null);
  if (!all.length) return <Text style={styles.muted}>No {variant}s from the provider</Text>;
  return (
    <View style={{ gap: 10 }}>
      {languages.length > 1 && (
        <ChipRow>
          <Chip title="All" selected={language === null} action={() => setLanguage(null)} />
          {languages.map((code) => (
            <Chip
              key={code || "none"}
              title={code ? languageName(code) || code.toUpperCase() : "No text"}
              selected={language === code}
              action={() => setLanguage(code)}
            />
          ))}
        </ChipRow>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {filterCandidates(all, language).map((candidate) => (
          <Candidate
            key={candidate.file}
            api={api}
            candidate={candidate}
            variant={variant}
            busy={choosing === candidate.file}
            disabled={disabled}
            choose={() => choose(candidate.file)}
          />
        ))}
      </View>
    </View>
  );
}

export function ArtworkImages({
  api,
  kind,
  id,
  selection,
  square,
  uploads,
  disabled,
  note,
  run,
  onChange,
}: {
  api: Api;
  kind: ArtworkKind;
  id: string;
  selection: Selection;
  note: ReactNode;
  square: boolean;
  uploads: boolean;
  disabled: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef | null) => Promise<void>;
}) {
  const styles = useStyles();
  const source = artworkGallerySource(selection);
  const artwork = selection.artwork ?? null;
  const [browsing, setBrowsing] = useState<ArtworkVariant | null>(null);
  const [candidates, setCandidates] = useState<ArtworkCandidates | null>(null);
  const [busy, setBusy] = useState<ArtworkVariant | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const locked = disabled || busy !== null;
  const change = (variant: ArtworkVariant, work: () => Promise<ArtworkRef | null>, file?: string) =>
    void run(async () => {
      setBusy(variant);
      setChoosing(file ?? null);
      try {
        await onChange(await work());
      } finally {
        setBusy(null);
        setChoosing(null);
        setBrowsing(null);
      }
    });
  const browse = (variant: ArtworkVariant) => {
    setBrowsing(variant);
    if (candidates || !source) return;
    void run(async () => {
      try {
        setCandidates(await loadArtworkCandidates(api, kind, id, source));
      } catch (error) {
        setBrowsing(null);
        throw error;
      }
    });
  };
  const upload = (variant: ArtworkVariant) =>
    void run(async () => {
      const image = await Media.pickImage();
      if (!image) return;
      const file = await (await fetch(image)).blob();
      change(variant, () => uploadArtworkImage(api, kind, id, variant, file));
    });
  const variants: ArtworkVariant[] = square ? ["poster"] : ["poster", "backdrop"];
  return (
    <View style={styles.form}>
      {variants.map((variant) => (
        <Slot
          key={variant}
          api={api}
          variant={variant}
          label={square ? "Cover" : variantLabels[variant]}
          artwork={artwork}
          busy={busy === variant}
          disabled={locked || (variant === "backdrop" && !artwork)}
          gallery={Boolean(source)}
          browse={() => browse(variant)}
          upload={uploads ? () => upload(variant) : undefined}
          remove={
            variant === "backdrop"
              ? () => change(variant, () => removeArtworkImage(api, kind, id))
              : undefined
          }
        >
          {variant === "poster" && note}
        </Slot>
      ))}
      {browsing && source && (
        <ThemedModal
          title={square ? "Cover" : variantLabels[browsing]}
          size="wide"
          steady
          close={() => setBrowsing(null)}
          closeDisabled={busy !== null}
        >
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: focusInset }}>
            {candidates ? (
              <Gallery
                api={api}
                variant={browsing}
                candidates={candidates}
                choosing={choosing}
                disabled={locked}
                choose={(file) =>
                  change(
                    browsing,
                    () => chooseArtworkImage(api, kind, id, browsing, source, file),
                    file,
                  )
                }
              />
            ) : (
              <Loading label="Loading images" />
            )}
          </ScrollView>
        </ThemedModal>
      )}
    </View>
  );
}
