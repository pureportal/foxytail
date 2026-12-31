import { showDialog } from "../ConfirmDialog";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import type { ArtworkRef, Item } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { themeMetrics } from "@foxytail/design";
import { message, metadataKindLabel } from "@foxytail/features";
import { Chip, ChipRow, listEndPadding, Loading, useStyles } from "../controls";
import { Icon } from "../Icon";
import { ErrorNotice } from "../Notices";
import { Text } from "../ThemedText";
import { ThemedModal } from "../ThemedModal";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { ArtworkImage, artworkFill } from "../ArtworkImage";
import { ArtworkPanel } from "../artwork/ArtworkPanel";
import { MetadataDetails } from "./MetadataDetails";
import { MetadataHistory } from "./MetadataHistory";
import { MetadataProvider } from "./MetadataProvider";
import { MovieMetadataLinks } from "./MovieMetadataLinks";
import { useMetadataRecord } from "./useMetadataRecord";

type Tab = "details" | "artwork" | "provider" | "history";

const tabs: [Tab, string][] = [
  ["details", "Details"],
  ["artwork", "Artwork"],
  ["provider", "Provider"],
  ["history", "History"],
];

export function MetadataEditor({
  api,
  item,
  run: report,
  onClose,
  onArtworkChange,
  onSaved,
  movie,
}: {
  api: Api;
  item: Item;
  run: (work: () => Promise<void>) => Promise<void>;
  onClose: () => void;
  onArtworkChange: (artwork: ArtworkRef | null) => Promise<void>;
  onSaved?: () => Promise<void>;
  movie?: string;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("details");
  const [preview, setPreview] = useState<ArtworkRef | null>(item.artwork ?? null);
  const run = (work: () => Promise<void>) =>
    report(async () => {
      setError("");
      try {
        await work();
      } catch (error) {
        setError(message(error));
      }
    });
  const state = useMetadataRecord(api, item, run, onSaved);
  const refreshed = async () => {
    await state.load();
    await onSaved?.();
  };
  const provider = <MetadataProvider api={api} item={item} run={run} onRefresh={refreshed} />;
  const close = () => {
    if (state.busy) return;
    if (!state.changed) {
      onClose();
      return;
    }
    showDialog("Discard unsaved changes?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard changes", style: "destructive", onPress: onClose },
    ]);
  };
  return (
    <ThemedModal
      title="Metadata"
      size="full"
      close={close}
      closeDisabled={state.busy}
      heading={
        <View style={[styles.row, { flex: 1, gap: 12, flexWrap: "nowrap" }]}>
          <View
            style={{
              width: 48,
              height: item.kind === "music" ? 48 : 72,
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              borderRadius: themeMetrics(theme).radius,
              backgroundColor: palette.raised,
            }}
          >
            {preview ? (
              <ArtworkImage api={api} artwork={preview} style={artworkFill} />
            ) : (
              <Icon name="palette" size={20} color={palette.muted} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.section}>
              {state.draft?.title || item.title}
            </Text>
            <Text style={styles.muted}>{metadataKindLabel(item.kind)}</Text>
          </View>
        </View>
      }
    >
      <ChipRow>
        {tabs.map(([value, label]) => (
          <Chip key={value} title={label} selected={tab === value} action={() => setTab(value)} />
        ))}
      </ChipRow>
      {!!error && <ErrorNotice message={error} />}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: listEndPadding }}
        keyboardShouldPersistTaps="handled"
      >
        {tab === "details" &&
          (state.record ? (
            <MetadataDetails state={state} />
          ) : (
            !error && <Loading label="Loading metadata" />
          ))}
        {tab === "artwork" && (
          <ArtworkPanel
            api={api}
            kind={movie ? "movie" : "item"}
            id={movie ?? item.id}
            title={item.title}
            square={item.kind === "music"}
            run={run}
            onChange={async (next) => {
              setPreview(next);
              await onArtworkChange(next);
            }}
          />
        )}
        {tab === "provider" && (
          <View style={styles.form}>
            {movie ? (
              <MovieMetadataLinks api={api} id={movie} run={run} onRefresh={refreshed}>
                {provider}
              </MovieMetadataLinks>
            ) : (
              provider
            )}
          </View>
        )}
        {tab === "history" && <MetadataHistory state={state} restored={() => setTab("details")} />}
      </ScrollView>
    </ThemedModal>
  );
}
