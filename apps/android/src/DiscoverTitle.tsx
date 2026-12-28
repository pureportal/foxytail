import { useEffect, useRef, useState } from "react";
import { ScrollView, View, type ScrollViewInstance } from "react-native";
import {
  allPages,
  get_wanted_settings as wantedSettings,
  list_integrations,
  list_libraries,
  type Api,
} from "@foxytail/sdk";
import type {
  BookCategory,
  DiscoverDetails,
  DiscoverItem,
  DiscoverVersion,
  Identity,
  Integration,
} from "@foxytail/contracts";
import {
  bookCategoryLabels,
  bookRequestLanguages,
  canFollowDiscovered,
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverDetailsPath,
  discoverScopes,
  isProviderDiscoverKind,
  mediaLanguages,
  languageTag,
  message,
  requestDiscoverTitle,
  versionCategoryOf,
  wantedResolution,
  type DiscoverAcquisition,
  type DiscoverKind,
} from "@foxytail/features";
import { artworkFill } from "./ArtworkImage";
import { Button, Chip, Field, useStyles } from "./controls";
import { Disclosure } from "./Disclosure";
import { DiscoverFollow } from "./DiscoverFollow";
import { DiscoverImage } from "./DiscoverImage";
import { Hero, HeroOverview } from "./MediaPoster";
import { RequestVersions } from "./RequestVersions";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const deviceLanguages = [languageTag(Intl.DateTimeFormat().resolvedOptions().locale)];
const audioOptions: readonly (readonly [string, string])[] = [
  ["", "Profile default"],
  ...mediaLanguages.slice(0, 6),
];
const deviceAudio = deviceLanguages[0]?.slice(0, 2).toLowerCase() ?? "";
const defaultAudio =
  deviceAudio !== "en" && audioOptions.some(([code]) => code === deviceAudio) ? deviceAudio : "";

function facts(kind: DiscoverKind, item: DiscoverItem, details: DiscoverDetails | null) {
  const rating = item.rating ? `★ ${item.rating.toFixed(1)}` : null;
  if (kind === "music") return [item.format, item.releaseDate ?? item.year];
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
  requested?: () => void;
  openRequests: () => void;
  openLibrary?: () => void;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const palette = usePalette();
  const [details, setDetails] = useState<DiscoverDetails | null>(null);
  const [acquisition, setAcquisition] = useState<DiscoverAcquisition | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [audio, setAudio] = useState(defaultAudio);
  const [episode, setEpisode] = useState("");
  const [versions, setVersions] = useState<DiscoverVersion[]>(() => item.versions ?? []);
  const [skip, setSkip] = useState<number[]>([]);
  const [languages, setLanguages] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (problem) scroll.current?.scrollToEnd();
  }, [problem]);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const [details, libraries, integrations, settings] = await Promise.all([
        api.request<DiscoverDetails>(discoverDetailsPath(kind, item)),
        allPages((query) => list_libraries(api, query)),
        identity.admin
          ? allPages((query) => list_integrations(api, query))
          : Promise.resolve<Integration[]>([]),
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
          scopes: discoverScopes(picked, episode),
          languages: chosenLanguages,
          automatic: automatic ? { language: provider ? "" : audio } : null,
        });
        setSent(true);
        requested?.();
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
          automatic: { language: provider ? "" : audio },
          resolution,
        });
        setVersions((current) => [...current, { resolution, held: false, request: null }]);
        requested?.();
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  const video = Boolean(versionCategoryOf(kind));
  const mainRequest = !(item.inLibrary && video && item.entity === "movie");
  const extraVersions =
    identity.admin && video && acquisition?.automatic && (item.inLibrary || pending);
  const provider = isProviderDiscoverKind(kind);
  const options = identity.admin && !provider && (acquisition?.libraries.length ?? 0) > 0;
  const toggle = (season: number) => {
    setEpisode("");
    setPicked((current) =>
      current.includes(season)
        ? current.filter((value) => value !== season)
        : [...current, season].sort((a, b) => a - b),
    );
  };
  return (
    <ThemedModal title={item.title} size="wide" heading={null} close={close}>
      <ScrollView ref={scroll} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 12 }}>
        <Hero
          title={item.title}
          shape={kind === "music" ? "square" : "poster"}
          meta={facts(kind, item, details).filter(Boolean).join("  ·  ") || undefined}
          poster={
            item.poster ? (
              <DiscoverImage api={api} file={item.poster} size="w342" style={artworkFill} />
            ) : undefined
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
          {canFollowDiscovered(kind, item, identity.child) && (
            <View style={styles.row}>
              <DiscoverFollow api={api} tmdbId={item.id} run={run} />
            </View>
          )}
        </Hero>
        {item.inLibrary && !sent && (
          <View style={[styles.row, { gap: 8 }]}>
            <Text accessibilityRole="text" style={styles.text}>
              Already in your library.
            </Text>
            {openLibrary && (
              <Button
                preferredFocus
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
                  <Button
                    title="All"
                    selected={!picked.length}
                    action={() => {
                      setPicked([]);
                      setEpisode("");
                    }}
                  />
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
            {options && (
              <View style={{ alignSelf: "flex-start", minWidth: 240 }}>
                <Disclosure
                  label="Options"
                  summary={<Text style={[styles.label, { flex: 1 }]}>Options</Text>}
                >
                  <Text style={styles.muted}>Audio</Text>
                  <View style={[styles.row, { gap: 6 }]}>
                    {audioOptions.map(([code, name]) => (
                      <Chip
                        key={code}
                        title={name}
                        selected={audio === code}
                        action={() => setAudio(code)}
                      />
                    ))}
                  </View>
                  {picked.length === 1 && (
                    <Field
                      label="Single episode"
                      placeholder="All"
                      keyboardType="number-pad"
                      maxLength={5}
                      value={episode}
                      onChangeText={(value) => setEpisode(value.replace(/\D/g, ""))}
                    />
                  )}
                </Disclosure>
              </View>
            )}
            <View style={styles.row}>
              <Button
                primary
                preferredFocus
                title={
                  item.inLibrary
                    ? video
                      ? "Request missing episodes"
                      : "Request another version"
                    : acquisition?.automatic
                      ? "Request and download"
                      : "Request"
                }
                busy={busy}
                disabled={
                  acquisition === null || (languageChoices.length > 0 && !chosenLanguages.length)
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
          <RequestVersions
            versions={versions}
            skip={skip}
            busy={busy}
            preferredFocus={!mainRequest && !openLibrary}
            request={requestVersion}
          />
        )}
        {problem !== "" && (pending || !mainRequest) && (
          <Text accessibilityRole="alert" style={styles.error}>
            {problem}
          </Text>
        )}
      </ScrollView>
    </ThemedModal>
  );
}
