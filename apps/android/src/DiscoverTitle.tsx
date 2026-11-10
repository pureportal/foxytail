import { useEffect, useState } from "react";
import { Modal, Platform, ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Api } from "@foxytail/sdk";
import type {
  DecisionProfile,
  DiscoverDetails,
  DiscoverItem,
  Identity,
  Integration,
  Library,
} from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverScopes,
  message,
  requestDiscoverTitle,
  type DiscoverAcquisition,
  type DiscoverKind,
} from "@foxytail/features";
import { artworkFill } from "./ArtworkImage";
import { Button, IconButton, useStyles } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { Hero, HeroOverview } from "./MediaPoster";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export function DiscoverTitle({
  api,
  identity,
  item,
  kind,
  run,
  close,
  requested,
  openRequests,
}: {
  api: Api;
  identity: Identity;
  item: DiscoverItem;
  kind: DiscoverKind;
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
  requested: () => void;
  openRequests: () => void;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  const [details, setDetails] = useState<DiscoverDetails | null>(null);
  const [acquisition, setAcquisition] = useState<DiscoverAcquisition | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const [details, libraries, integrations, profiles] = await Promise.all([
        api.request<DiscoverDetails>(`/api/v1/discover/details?kind=${kind}&id=${item.id}`),
        api.request<Library[]>("/api/v1/libraries"),
        identity.admin ? api.request<Integration[]>("/api/v1/integrations") : Promise.resolve([]),
        identity.admin
          ? api.request<DecisionProfile[]>("/api/v1/decision-profiles")
          : Promise.resolve([]),
      ]);
      if (!active) return;
      setDetails(details);
      setAcquisition(discoverAcquisition(kind, libraries, integrations));
      setProfile(profiles.find((entry) => entry.is_default)?.id ?? null);
    });
    return () => {
      active = false;
    };
  }, [api, identity.admin, item.id, kind, run]);
  const seasons = (details?.seasons ?? []).filter((season) => season.episodes > 0);
  const missing =
    identity.admin && acquisition?.missing
      ? discoverAcquisitionHint(kind, acquisition.missing)
      : null;
  const pending = Boolean(item.request) || sent;
  const submit = () => {
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        const downloader = identity.admin ? acquisition?.downloader : null;
        await requestDiscoverTitle(api, {
          item,
          kind,
          scopes: discoverScopes(picked, ""),
          automatic: downloader
            ? { downloader: downloader.id, decisionProfile: profile, language: "" }
            : null,
        });
        setSent(true);
        requested();
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  const toggle = (season: number) =>
    setPicked((current) =>
      current.includes(season)
        ? current.filter((value) => value !== season)
        : [...current, season].sort((a, b) => a - b),
    );
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: palette.shade,
          padding: Platform.isTV ? 32 : 12,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 1040,
            maxHeight: height - (Platform.isTV ? 64 : 24),
            borderRadius: metrics.panelRadius,
            backgroundColor: palette.background,
            borderWidth: 1,
            borderColor: palette.hairlineStrong,
            overflow: "hidden",
          }}
        >
          <ScrollView contentContainerStyle={{ padding: Platform.isTV ? 20 : 12, gap: 12 }}>
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <IconButton icon="close" label={`Close ${item.title}`} action={close} />
            </View>
            <Hero
              title={item.title}
              meta={
                [
                  item.year,
                  details?.runtime ? `${details.runtime} min` : null,
                  item.rating ? `★ ${item.rating.toFixed(1)}` : null,
                  details?.status && details.status !== "Released" ? details.status : null,
                ]
                  .filter(Boolean)
                  .join("  ·  ") || undefined
              }
              poster={
                item.poster
                  ? (style) => (
                      <DiscoverImage api={api} file={item.poster} size="w342" style={style} />
                    )
                  : undefined
              }
              backdrop={
                theme.layout.backdrops && item.backdrop ? (
                  <DiscoverImage api={api} file={item.backdrop} size="w1280" style={artworkFill} />
                ) : undefined
              }
            >
              {details?.tagline ? (
                <Text style={[textStyles.body, { fontStyle: "italic", color: palette.muted }]}>
                  {details.tagline}
                </Text>
              ) : null}
              {item.overview ? <HeroOverview text={item.overview} /> : null}
              {details?.genres.length ? (
                <Text style={[textStyles.small, { color: palette.muted }]}>
                  {details.genres.join(", ")}
                </Text>
              ) : null}
            </Hero>
            {item.in_library && !sent && (
              <Text accessibilityRole="text" style={styles.text}>
                Already in your library.
              </Text>
            )}
            {pending ? (
              <View style={[styles.row, { gap: 8 }]}>
                <Text accessibilityLiveRegion="polite" style={styles.label}>
                  {sent ? "Requested." : "Already requested."}
                </Text>
                <Button preferredFocus title="View requests" action={openRequests} />
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {item.entity === "tv" && seasons.length > 0 && (
                  <View style={{ gap: 4 }}>
                    <Text style={styles.label}>Seasons</Text>
                    <View style={styles.row}>
                      <Button title="All" selected={!picked.length} action={() => setPicked([])} />
                      {seasons.map((season) => (
                        <Button
                          key={season.number}
                          title={season.number === 0 ? "Specials" : String(season.number)}
                          label={`${season.name} (${season.episodes})`}
                          selected={picked.includes(season.number)}
                          action={() => toggle(season.number)}
                        />
                      ))}
                    </View>
                  </View>
                )}
                <View style={styles.row}>
                  <Button
                    primary
                    preferredFocus
                    title={item.in_library ? "Request another version" : "Request"}
                    busy={busy}
                    disabled={acquisition === null}
                    action={submit}
                  />
                </View>
                {missing && <Text style={styles.muted}>{missing}</Text>}
                {problem !== "" && (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {problem}
                  </Text>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
