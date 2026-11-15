import { useEffect, useState } from "react";
import { Modal, Platform, ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { wanted as wantedSettings, type Api } from "@foxytail/sdk";
import type {
  BookCategory,
  DiscoverDetails,
  DiscoverItem,
  DiscoverVersion,
  Identity,
  Integration,
  Library,
} from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  bookCategoryLabels,
  bookRequestLanguages,
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverDetailsPath,
  discoverScopes,
  extraResolutions,
  languageTag,
  message,
  requestDiscoverTitle,
  resolutionLabel,
  versionCategoryOf,
  wantedResolution,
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

const deviceLanguages = [languageTag(Intl.DateTimeFormat().resolvedOptions().locale)];

function facts(kind: DiscoverKind, item: DiscoverItem, details: DiscoverDetails | null) {
  const rating = item.rating ? `★ ${item.rating.toFixed(1)}` : null;
  if (kind === "music") return [item.format, item.release_date ?? item.year];
  if (kind === "books")
    return [
      Object.hasOwn(bookCategoryLabels, item.kind)
        ? bookCategoryLabels[item.kind as BookCategory]
        : null,
      item.format,
      item.year,
      details?.volumes ? `${details.volumes} volumes` : null,
      details?.pages ? `${details.pages} pages` : null,
      rating,
    ];
  return [
    item.year,
    details?.runtime ? `${details.runtime} min` : null,
    rating,
    details?.status && details.status !== "Released" ? details.status : null,
  ];
}

export function DiscoverTitle({
  api,
  identity,
  item,
  integration,
  kind,
  run,
  close,
  requested,
  openRequests,
  openLibrary,
}: {
  api: Api;
  identity: Identity;
  item: DiscoverItem;
  integration: string;
  kind: DiscoverKind;
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
  requested: () => void;
  openRequests: () => void;
  openLibrary?: () => void;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  const [details, setDetails] = useState<DiscoverDetails | null>(null);
  const [acquisition, setAcquisition] = useState<DiscoverAcquisition | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [versions, setVersions] = useState<DiscoverVersion[]>(() => item.versions ?? []);
  const [skip, setSkip] = useState<number[]>([]);
  const [languages, setLanguages] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const [details, libraries, integrations, settings] = await Promise.all([
        api.request<DiscoverDetails>(discoverDetailsPath(kind, item)),
        api.request<Library[]>("/api/v1/libraries"),
        identity.admin ? api.request<Integration[]>("/api/v1/integrations") : Promise.resolve([]),
        identity.admin && versionCategoryOf(kind) ? wantedSettings(api) : Promise.resolve(null),
      ]);
      if (!active) return;
      setDetails(details);
      const main = settings && wantedResolution(settings.settings.versions, kind);
      setSkip(main ? [main] : []);
      setAcquisition(discoverAcquisition(kind, item, libraries, integrations));
    });
    return () => {
      active = false;
    };
  }, [api, identity.admin, item, kind, run]);
  const seasons = (details?.seasons ?? []).filter((season) => season.episodes > 0);
  const missing =
    identity.admin && acquisition?.missing
      ? discoverAcquisitionHint(kind, item, acquisition.missing)
      : null;
  const overview = item.overview ?? details?.overview;
  const languageChoices =
    kind === "books" ? bookRequestLanguages(item, details, deviceLanguages) : [];
  const chosenLanguages =
    languages ??
    deviceLanguages.filter((code) =>
      languageChoices.some((choice) => choice.code === code && !choice.held),
    );
  const addingLanguages = Boolean(item.request) && languageChoices.some((choice) => !choice.held);
  const pending = (Boolean(item.request) && !addingLanguages) || sent;
  const submit = () => {
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        const automatic = identity.admin && acquisition?.automatic;
        await requestDiscoverTitle(api, {
          item,
          kind,
          integration,
          scopes: discoverScopes(picked, ""),
          languages: chosenLanguages,
          automatic: automatic ? { language: "" } : null,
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
  const requestVersion = (resolution: number) => {
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        await requestDiscoverTitle(api, {
          item,
          kind,
          integration,
          scopes: [{ type: "title" }],
          languages: [],
          automatic: { language: "" },
          resolution,
        });
        setVersions((current) => [...current, { resolution, held: false, request: null }]);
        requested();
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  const video = Boolean(versionCategoryOf(kind));
  const mainRequest = !(item.in_library && video && item.entity === "movie");
  const extra = extraResolutions(versions).filter((resolution) => !skip.includes(resolution));
  const extraVersions =
    identity.admin &&
    video &&
    acquisition?.automatic &&
    (item.in_library || pending) &&
    (extra.length > 0 || versions.length > 0);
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
              shape={kind === "music" ? "square" : "poster"}
              meta={facts(kind, item, details).filter(Boolean).join("  ·  ") || undefined}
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
              {item.creators.length > 0 ? (
                <Text style={[textStyles.label, { color: palette.text }]}>
                  {item.creators.join(", ")}
                </Text>
              ) : null}
              {details?.tagline ? (
                <Text style={[textStyles.body, { fontStyle: "italic", color: palette.muted }]}>
                  {details.tagline}
                </Text>
              ) : null}
              {overview ? <HeroOverview text={overview} /> : null}
              {details?.genres.length ? (
                <Text style={[textStyles.small, { color: palette.muted }]}>
                  {details.genres.join(", ")}
                </Text>
              ) : null}
            </Hero>
            {item.in_library && !sent && (
              <View style={[styles.row, { gap: 8 }]}>
                <Text accessibilityRole="text" style={styles.text}>
                  Already in your library.
                </Text>
                {openLibrary && (
                  <Button
                    icon={kind === "music" ? "music" : "book"}
                    title="Open in library"
                    action={openLibrary}
                  />
                )}
              </View>
            )}
            {!mainRequest ? null : pending ? (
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
                {languageChoices.length > 0 && (
                  <View style={{ gap: 4 }}>
                    <Text style={styles.label}>Languages</Text>
                    <View style={styles.row}>
                      {languageChoices.map((choice) => (
                        <Button
                          key={choice.code}
                          title={choice.name}
                          selected={choice.held || chosenLanguages.includes(choice.code)}
                          disabled={choice.held}
                          action={() =>
                            setLanguages(
                              chosenLanguages.includes(choice.code)
                                ? chosenLanguages.filter((code) => code !== choice.code)
                                : [...chosenLanguages, choice.code],
                            )
                          }
                        />
                      ))}
                    </View>
                  </View>
                )}
                <View style={styles.row}>
                  <Button
                    primary
                    preferredFocus
                    title={
                      item.in_library
                        ? video
                          ? "Request missing episodes"
                          : "Request another version"
                        : acquisition?.automatic
                          ? "Request and download"
                          : "Request"
                    }
                    busy={busy}
                    disabled={
                      acquisition === null ||
                      (languageChoices.length > 0 && !chosenLanguages.length)
                    }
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
            {extraVersions && (
              <View accessibilityLabel="Versions" style={[styles.row, { gap: 8 }]}>
                {versions.map((version) => (
                  <Text key={version.resolution} style={styles.label}>
                    {version.held
                      ? resolutionLabel(version.resolution)
                      : `${resolutionLabel(version.resolution)} requested`}
                  </Text>
                ))}
                {extra.map((resolution) => (
                  <Button
                    key={resolution}
                    title={`Request in ${resolutionLabel(resolution)}`}
                    busy={busy}
                    action={() => requestVersion(resolution)}
                  />
                ))}
              </View>
            )}
            {problem !== "" && (pending || !mainRequest) && (
              <Text accessibilityRole="alert" style={styles.error}>
                {problem}
              </Text>
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
