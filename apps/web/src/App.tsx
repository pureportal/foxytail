import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  useRef,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  Api,
  ApiError,
  isApprovalCancelled,
  checkServer,
  parseDeviceCredential,
  savedServers,
  renameSavedServer,
  resolve_movie_playback,
  control_playback,
  serverCapabilities,
  get_item,
  unlock_protected_content,
  type DeviceChallenge,
  type SavedServer,
  type ServerConnection,
} from "@foxytail/sdk";
import type {
  Identity,
  Item,
  CollectionChoice,
  MoviePlayback,
  MoviePlaybackInput,
  Notification,
  RemoteCommand,
  RemoteReceiver,
} from "@foxytail/contracts";
import { isWindows, invoke } from "./native";
import { ViewerChoices, WhoIsWatching } from "./WhoIsWatching";
import { WindowsUpdates } from "./WindowsUpdates";
import { windowsDeviceVault } from "./windows-credentials";
import { claimInvitation, signInWithBrowser } from "./windows-sign-in";
import {
  DevicePairing,
  LyricsView,
  SleepTimer,
  WatchingCheck,
  remoteSeriesStart,
  takeOverPlayback,
  defaultBookFilters,
  episodeLabel,
  message,
  notificationTitle,
  clearImageCache,
} from "@foxytail/features";
import {
  MusicQueue,
  VideoQueue,
  type VideoQueuePlayer,
  type VideoQueueStart,
} from "@foxytail/features";
import { connectionFailure, ServerChooser } from "./ServerChooser";
import { needsSignInSetup } from "./auth/signInSetup";
import { Brand } from "./Brand";
import { AppChrome } from "./AppChrome";
import { grownUpScreens } from "./navigation";
import { UploadsProvider } from "./uploads/UploadsProvider";
import { ApprovalPrompt } from "./approval/ApprovalPrompt";
import { UploadButton } from "./uploads/UploadDialog";
import {
  bookSearch,
  franchiseMedia,
  musicDetail,
  musicDetailPath,
  readRoute,
  screenNoun,
  searchString,
  useRouter,
  type Pane,
  type ReturnTo,
  type Screen,
} from "./routes";
import { KeptScreen } from "./KeptScreen";
import { LoadFailures } from "./LoadRetry";
import { ScreenTitle } from "./ScreenTitle";
import { useProfileAppearance } from "./theme/ThemeProvider";
import { PageTransition } from "./Reveal";
import { Spinner } from "./Spinner";
import { Icon } from "./Icon";
import { preparePlan } from "./plan/usePlan";
import { ProtectedToggle } from "./ProtectedToggle";
import { useRemoteControl } from "./useRemoteControl";
import { Home } from "./Home";
import { speechRecordingSupported } from "./recommendations/speechRecorder";
import { Modal } from "./Modal";
import { rememberDiscoverTarget } from "./discover/discoverMemory";
import { ErrorNotice } from "./ErrorNotice";
import { Toasts, notify } from "./Toasts";
import { RemotePlaybackButton } from "./RemotePlayback";
import { NotificationsButton } from "./notifications/Notifications";
import { Activation } from "./Activation";
import { ScreenLoader } from "./ScreenLoader";
import { useCurrentRelease } from "./useCurrentRelease";
import { useUnsavedChanges } from "./useUnsavedChanges";
import { useRememberedBrowsing } from "./useBrowsingPreferences";
import {
  OfflineLibrary,
  loadNextFranchiseTitle,
  offlineOwner,
  type OfflineEntry,
  type TitleTarget,
  type DiscoverTarget,
} from "@foxytail/features";
import { capabilities, type MoviePlaybackResolver } from "./playbackCapabilities";
import { desktopOfflineStore } from "./offline/desktopStore";
import { DeviceSettingsProvider, useDeviceSettingsSync } from "./deviceSettings";
import { OfflineProvider } from "./offline/OfflineContext";
import { useOfflineSync } from "./offline/useOfflineSync";
import { StableLabel } from "./StableLabel";

const loadPlayer = () => import("./Player").then(({ Player }) => ({ default: Player }));
const Player = lazy(loadPlayer);
const MetadataEditor = lazy(() =>
  import("./MetadataEditor").then(({ MetadataEditor }) => ({ default: MetadataEditor })),
);
const CommandPalette = lazy(() =>
  import("./CommandPalette").then(({ CommandPalette }) => ({ default: CommandPalette })),
);
const AccountSignIn = lazy(() =>
  import("./auth/AccountSignIn").then(({ AccountSignIn }) => ({ default: AccountSignIn })),
);
const SignInSetup = lazy(() =>
  import("./auth/AccountSignIn").then(({ SignInSetup }) => ({ default: SignInSetup })),
);
const Settings = lazy(() => import("./Settings").then(({ Settings }) => ({ default: Settings })));
const Requests = lazy(() => import("./Requests").then(({ Requests }) => ({ default: Requests })));
const Discover = lazy(() => import("./Discover").then(({ Discover }) => ({ default: Discover })));
const Downloads = lazy(() =>
  import("./Downloads").then(({ Downloads }) => ({ default: Downloads })),
);
const Music = lazy(() => import("./Music").then(({ Music }) => ({ default: Music })));
const Television = lazy(() =>
  import("./Television").then(({ Television }) => ({ default: Television })),
);
const Collections = lazy(() =>
  import("./Collections").then(({ Collections }) => ({ default: Collections })),
);
const AskAi = lazy(() =>
  import("./recommendations/AskAi").then(({ AskAi }) => ({ default: AskAi })),
);
const ComingUp = lazy(() => import("./ComingUp").then(({ ComingUp }) => ({ default: ComingUp })));
const Person = lazy(() => import("./Person").then(({ Person }) => ({ default: Person })));
const Franchises = lazy(() =>
  import("./franchises/Franchises").then(({ Franchises }) => ({ default: Franchises })),
);
const Movies = lazy(() => import("./Movies").then(({ Movies }) => ({ default: Movies })));
const Books = lazy(() => import("./Books").then(({ Books }) => ({ default: Books })));
const YouTube =
  import.meta.env.FOXYTAIL_CHANNEL === "web"
    ? lazy(() => import("./youtube/YouTube").then(({ YouTube }) => ({ default: YouTube })))
    : null;
const OfflineScreen = lazy(() =>
  import("./offline/OfflineScreen").then(({ OfflineScreen }) => ({ default: OfflineScreen })),
);
const OfflinePlayer = lazy(() =>
  import("./offline/OfflinePlayer").then(({ OfflinePlayer }) => ({ default: OfflinePlayer })),
);
const playerPreloadDelay = 3000;
const offlineOwnerKey = "foxytail.offline.owner";
const noSubscription = () => () => undefined;
const noSnapshot = () => null;

const sharedIdleMillis = 10 * 60 * 1000;

async function viewerRequired(restore: () => Promise<Identity>): Promise<Identity | null> {
  try {
    return await restore();
  } catch (error) {
    if (error instanceof ApiError && error.code === "session_locked") return null;
    throw error;
  }
}

export function App() {
  useRemoteControl();
  const mayLeave = useUnsavedChanges();
  const allowLocalHttp = !isWindows() || import.meta.env.DEV;
  const [api, setApi] = useState(() => new Api());
  const activation = !isWindows() && window.location.pathname === "/activate";
  const activationCode =
    activation && (!api.origin || api.origin === window.location.origin)
      ? (new URLSearchParams(window.location.search).get("code") ?? undefined)
      : undefined;
  const scope = useRef(0);
  const videoAction = useRef(0);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const appearanceSettled = useProfileAppearance(
    identity ? api : null,
    identity?.profileId ?? null,
  );
  const [choosingViewers, setChoosingViewers] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [features, setFeatures] = useState<{ assistant: boolean; speech: boolean } | null>(null);
  useEffect(() => {
    if (!identity) {
      setFeatures(null);
      return;
    }
    let active = true;
    void Promise.all([
      serverCapabilities(api).then(
        ({ assistant, speech }) => ({
          assistant,
          speech: speech && speechRecordingSupported(),
        }),
        () => ({ assistant: false, speech: false }),
      ),
      preparePlan(api),
    ]).then(([loaded]) => active && setFeatures(loaded));
    return () => {
      active = false;
    };
  }, [api, identity?.sessionId, identity?.profileId]);
  const activeSession = useRef<string | null>(null);
  activeSession.current = identity?.sessionId ?? null;
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [error, setError] = useState("");
  const { panes, navigate, back } = useRouter(!activation, mayLeave);
  const current = panes.at(-1)!;
  const route = current.route;
  const screen = route.screen;
  const seriesFranchises = searchString({ media: "series" });
  const remembered = useRememberedBrowsing(
    api.origin || window.location.origin,
    identity,
    route,
    navigate,
    !activation,
  );
  const show = useCallback(
    (screen: Screen, detail: string | null = null, replace = false) =>
      navigate({ screen, detail, search: "" }, { replace }),
    [navigate],
  );
  const [homeVersion, setHomeVersion] = useState(0);
  const [playing, setPlaying] = useState<Item | null>(null);
  const [remoteTarget, setRemoteTarget] = useState<RemoteReceiver | null>(null);
  const [playingFile, setPlayingFile] = useState<{
    id: string;
    fingerprint: string;
  } | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [queuePlayback, setQueuePlayback] = useState<"music" | "television" | null>(null);
  const [videoPlayer, setVideoPlayer] = useState<VideoQueuePlayer | null>(null);
  const [playerGeneration, setPlayerGeneration] = useState(0);
  const [pin, setPin] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const pinInput = useRef<HTMLInputElement>(null);
  const [serverChooser, setServerChooser] = useState(false);
  const [searching, setSearching] = useState(false);
  const [browserSignIn, setBrowserSignIn] = useState(false);
  const [challenge, setChallenge] = useState<DeviceChallenge | null>(null);
  const devicePairing = useMemo(() => new DevicePairing(), []);
  const pairingState = useSyncExternalStore(devicePairing.subscribe, devicePairing.getSnapshot);
  const [savedAddresses, setSavedAddresses] = useState(() => {
    try {
      return {
        servers: savedServers(
          JSON.parse(localStorage.getItem("foxytail.servers") ?? "[]"),
          allowLocalHttp,
        ),
        damaged: false,
      };
    } catch {
      return { servers: [] as SavedServer[], damaged: true };
    }
  });
  const servers = savedAddresses.servers;
  const clearBrowsing = useCallback(() => {
    remembered.current = {};
    setPlayingFile(null);
  }, []);
  const [loadFailures, setLoadFailures] = useState(0);
  const run = useCallback(async (work: () => Promise<void>) => {
    const generation = scope.current;
    setError("");
    try {
      await work();
    } catch (error) {
      if (
        isApprovalCancelled(error) ||
        (error instanceof ApiError &&
          (error.code === "session_changed" ||
            (error.code === "sign_in_required" && generation !== scope.current)))
      )
        return;
      setError(message(error));
      setLoadFailures((count) => count + 1);
    }
  }, []);
  const playbackError = useCallback((error: unknown) => setError(message(error)), []);
  const [offlineLibrary] = useState(() =>
    isWindows()
      ? new OfflineLibrary(
          desktopOfflineStore,
          async () => (await capabilities(document.createElement("video"))).supported,
        )
      : null,
  );
  useEffect(() => offlineLibrary?.watch(), [offlineLibrary]);
  const offlineServer = servers.find((server) => server.origin === api.origin)?.server_id;
  const owner =
    offlineLibrary && identity && offlineServer
      ? offlineOwner(offlineServer, identity.accountId)
      : null;
  useEffect(() => {
    if (owner) localStorage.setItem(offlineOwnerKey, owner);
  }, [owner]);
  const offlineSyncError = useOfflineSync(offlineLibrary, identity ? api : null, owner);
  const reportBackground = useCallback(
    (failure: unknown) =>
      void run(async () => {
        throw failure;
      }),
    [run],
  );
  const deviceSettings = useDeviceSettingsSync(
    api,
    identity?.sessionId ?? null,
    offlineLibrary,
    reportBackground,
  );
  const [offlineMode, setOfflineMode] = useState(false);
  useEffect(() => {
    document.querySelector(".app")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [offlineMode]);
  const [offlinePlaying, setOfflinePlaying] = useState<{
    entry: OfflineEntry;
    queue: OfflineEntry[];
  } | null>(null);
  const offlineSnapshot = useSyncExternalStore(
    offlineLibrary?.subscribe ?? noSubscription,
    offlineLibrary?.getSnapshot ?? noSnapshot,
  );
  const storedOwner = offlineLibrary ? localStorage.getItem(offlineOwnerKey) : null;
  const storedDownloads = offlineSnapshot?.entries.some((entry) => entry.owner === storedOwner);
  useEffect(() => {
    if (!identity || activation || serverChooser || playing) return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey)
        return;
      event.preventDefault();
      setSearching((open) => !open);
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [identity, activation, serverChooser, playing]);
  const musicQueue = useMemo(() => new MusicQueue(api), [api, identity?.profileId]);
  const lyrics = useMemo(() => new LyricsView(api), [api, identity?.profileId, identity?.unlocked]);
  useEffect(() => () => lyrics.clear(), [lyrics]);
  const sleepTimer = useMemo(
    () => new SleepTimer(() => performance.now()),
    [api, identity?.profileId],
  );
  useEffect(() => () => sleepTimer.clear(), [sleepTimer]);
  const watching = useMemo(() => new WatchingCheck(() => performance.now()), []);
  useEffect(() => {
    return api.subscribeSessionInvalidation((reason) => {
      if (activeSession.current === null) return;
      const generation = ++scope.current;
      activeSession.current = null;
      videoAction.current++;
      sleepTimer.clear();
      clearBrowsing();
      setIdentity(null);
      setChoosingViewers(false);
      setPlaying(null);
      setEditing(null);
      setBrowserSignIn(false);
      setChallenge(null);
      setPin("");
      setUnlocking(false);
      setHiding(false);
      show("Home", null, true);
      setApi(new Api(api.origin));
      setError(
        reason === "expired"
          ? "Session expired. Sign in or reconnect."
          : "Session changed. Sign in or reconnect.",
      );
      if (isWindows()) {
        setServerChooser(true);
        const server = servers.find((server) => server.origin === api.origin);
        if (server)
          void invoke("forget_credential", {
            serverId: server.server_id,
            origin: server.origin,
          }).catch((error) => {
            if (generation === scope.current) setError(message(error));
          });
      }
    });
  }, [api, clearBrowsing, sleepTimer, servers, show]);
  useEffect(() => {
    if (!identity) return;
    let disposed = false;
    let checking = false;
    const check = () => {
      if (disposed || checking || document.visibilityState === "hidden") return;
      checking = true;
      void api
        .verifySession()
        .catch((error) => {
          if (
            !disposed &&
            !(
              error instanceof ApiError &&
              (error.code === "session_changed" || error.code === "sign_in_required")
            )
          )
            setError(message(error));
        })
        .finally(() => {
          checking = false;
        });
    };
    check();
    const timer = setInterval(check, 15000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [api, identity?.sessionId]);
  useEffect(() => {
    setPlayingFile(null);
  }, [api, identity?.profileId, identity?.unlocked]);
  useEffect(() => {
    setRemoteTarget(null);
  }, [api, identity?.sessionId, identity?.profileId]);
  const [signInSetup, setSignInSetup] = useState<boolean | null>(null);
  useEffect(() => {
    if (!identity) {
      setSignInSetup(null);
      return;
    }
    if (!identity.admin || isWindows()) {
      setSignInSetup(false);
      return;
    }
    let active = true;
    needsSignInSetup().then(
      (needed) => active && setSignInSetup(needed),
      () => active && setSignInSetup(false),
    );
    return () => {
      active = false;
    };
  }, [identity?.admin, identity?.sessionId]);
  useEffect(() => {
    if (identity && !identity.admin && screen === "Downloads") show("Home", null, true);
    if (identity && !offlineLibrary && screen === "Offline") show("Home", null, true);
    if (identity?.child && grownUpScreens.includes(screen)) show("Home", null, true);
    if (screen === "People" && !route.detail) show("Home", null, true);
    if (identity?.deviceSettings === "unavailable" && screen === "Settings")
      show("Home", null, true);
  }, [identity, screen, route.detail, show]);
  useEffect(() => {
    if (!playing) setPlayingFile(null);
  }, [playing]);
  const videoQueue = useMemo(
    () => new VideoQueue(api),
    [api, identity?.profileId, identity?.unlocked],
  );
  const videoQueueState = useSyncExternalStore(videoQueue.subscribe, videoQueue.getSnapshot);
  useEffect(() => {
    if (identity) void run(() => videoQueue.restore());
    return () => videoQueue.clear();
  }, [videoQueue, Boolean(identity), run]);
  const attachVideo = useCallback(
    async (session: string) => {
      if (videoPlayer) await videoQueue.attach(videoPlayer, session);
    },
    [videoQueue, videoPlayer],
  );
  useEffect(() => {
    if (identity) void run(() => musicQueue.restore());
  }, [musicQueue, Boolean(identity), run]);
  async function playRemotely(target: RemoteReceiver, command: RemoteCommand) {
    try {
      await control_playback(api, { id: target.id }, { command });
    } catch (error) {
      if (error instanceof ApiError && error.code === "receiver_unavailable") setRemoteTarget(null);
      throw error;
    }
    notify(`Playing on ${target.name}`);
  }
  async function continueHere(receiver: RemoteReceiver) {
    const { source, position } = await takeOverPlayback(api, receiver);
    setRemoteTarget(null);
    switch (source.type) {
      case "movie":
        await playMovie(
          source.movieId,
          {
            editionId: source.editionId,
            fileId: source.fileId,
            expectedFingerprint: source.expectedFingerprint,
            resume: false,
            startPosition: position,
          },
          undefined,
          true,
        );
        break;
      case "series":
        await startVideo(source.seriesId ?? undefined, remoteSeriesStart(source), position);
        break;
      case "music":
        await startMusic(source.items, source.position, position);
        break;
      case "item":
        playItem(await get_item(api, { id: source.itemId }), position);
        break;
    }
  }
  function playItem(item: Item, takenOverAt?: number) {
    if (remoteTarget && takenOverAt === undefined) {
      const target = remoteTarget;
      void run(() =>
        playRemotely(
          target,
          item.kind === "music"
            ? { type: "music", items: [item.id], position: 0 }
            : { type: "item", itemId: item.id },
        ),
      );
      return;
    }
    setError("");
    sleepTimer.clear();
    setPlayingFile(null);
    videoAction.current++;
    videoQueue.stop();
    setVideoPlayer(null);
    setQueuePlayback(null);
    setPlayerGeneration((value) => value + 1);
    setPlaying(takenOverAt === undefined ? item : { ...item, position: takenOverAt });
  }
  function openTitle(target: TitleTarget) {
    if (target.type === "series") show("Series", target.id);
    else if (target.type === "movie") show("Movies", target.id);
    else if (target.type === "book") show("Books", target.id);
    else show("Music", musicDetailPath({ kind: "album", id: target.id }));
  }
  function openNotification(notification: Notification) {
    if (notification.kind === "sign_in_ending") return show("Settings", "ai");
    const target = notificationTitle(notification);
    if (target) openTitle(target);
    else show("Requests");
  }
  async function openSaved({ target }: CollectionChoice) {
    if (target.type !== "item") {
      openTitle(target);
      return;
    }
    const generation = scope.current;
    const item = await get_item(api, { id: target.id });
    if (generation === scope.current) playItem(item);
  }
  function askAi(question: string, spoken = false) {
    navigate({
      screen: "Ask AI",
      detail: null,
      search: `?${new URLSearchParams(spoken ? { q: question, voice: "1" } : { q: question })}`,
    });
  }
  const openPerson = (name: string) => show("People", name);
  function openDiscovered(target: DiscoverTarget) {
    rememberDiscoverTarget(target);
    navigate({
      screen: "Discover",
      detail: target.item.id,
      search: searchString({
        kind: target.kind === "movie" ? null : target.kind,
      }),
    });
  }
  function playTitle(target: TitleTarget) {
    return target.type === "movie" ? playMovieById(target.id) : startVideo(target.id);
  }
  function playFranchise(id: string) {
    void run(async () => {
      const title = await loadNextFranchiseTitle(api, id);
      if (title) await playTitle(title);
      else show("Franchises", id);
    });
  }
  function playMovieById(id: string) {
    return playMovie(id, { resume: true });
  }
  async function playMovie(
    movie: string,
    input: Omit<MoviePlaybackInput, "capabilities">,
    resolve: MoviePlaybackResolver = async (request) =>
      resolve_movie_playback(api, { id: movie }, await request()),
    takenOver = false,
  ) {
    if (remoteTarget && !takenOver)
      return playRemotely(remoteTarget, {
        type: "movie",
        movieId: movie,
        editionId: input.editionId ?? null,
        fileId: input.fileId ?? null,
        expectedFingerprint: input.expectedFingerprint ?? null,
        resume: input.resume ?? true,
        startPosition: input.startPosition ?? null,
      });
    const generation = scope.current;
    const action = ++videoAction.current;
    let selected: MoviePlayback | null;
    try {
      selected = await resolve(async () => ({
        ...input,
        capabilities: (await capabilities(document.createElement("video"))).supported,
      }));
    } catch (error) {
      if (generation === scope.current && action === videoAction.current) throw error;
      return;
    }
    if (!selected || generation !== scope.current || action !== videoAction.current) return;
    playItem(
      { ...selected.version.item, position: selected.position },
      takenOver ? selected.position : undefined,
    );
    setPlayingFile({ id: selected.version.fileId, fingerprint: selected.version.fingerprint });
  }
  async function playQueued(id: string | null, generation: number, start = 0) {
    setPlayingFile(null);
    videoAction.current++;
    if (generation !== scope.current) return;
    setError("");
    setPlaying(null);
    if (!id) {
      sleepTimer.clear();
      return;
    }
    const item = await get_item(api, { id });
    if (generation !== scope.current) return;
    videoQueue.stop();
    setVideoPlayer(null);
    setQueuePlayback("music");
    setPlayerGeneration((value) => value + 1);
    setPlaying({ ...item, position: start });
  }
  async function startMusic(items: string[], position = 0, takenOverAt?: number) {
    if (remoteTarget && takenOverAt === undefined)
      return playRemotely(remoteTarget, { type: "music", items, position });
    sleepTimer.clear();
    setPlayingFile(null);
    videoAction.current++;
    videoQueue.stop();
    setPlaying(null);
    const generation = scope.current;
    await playQueued(await musicQueue.replace(items, position), generation, takenOverAt);
  }
  async function advanceMusic(direction: 1 | -1, ended = false) {
    if (ended && sleepTimer.expired) return;
    if (!ended) sleepTimer.resume();
    const generation = scope.current;
    await playQueued(await musicQueue.advance(direction, ended), generation);
  }
  async function playVideo(
    result: Awaited<ReturnType<VideoQueue["start"]>>,
    generation: number,
    action: number,
  ) {
    if (generation !== scope.current || action !== videoAction.current) return;
    setError("");
    setPlayingFile(null);
    setPlaying(null);
    if (!result) return;
    setVideoPlayer(result.player);
    setQueuePlayback("television");
    setPlayerGeneration((value) => value + 1);
    setPlaying(result.item);
  }
  async function startVideo(series?: string, from?: VideoQueueStart, takenOverAt?: number) {
    if (remoteTarget && takenOverAt === undefined)
      return playRemotely(remoteTarget, {
        type: "series",
        seriesId: series ?? null,
        startEpisodeId: from?.startEpisodeId ?? null,
        order: from?.order ?? null,
        orderId: from?.orderId ?? null,
        shuffle: from?.shuffle ?? false,
      });
    sleepTimer.clear();
    watching.attended();
    const generation = scope.current;
    const action = ++videoAction.current;
    setPlaying(null);
    const started = await videoQueue.start(series, from);
    await playVideo(
      started && takenOverAt !== undefined
        ? { ...started, item: { ...started.item, position: takenOverAt } }
        : started,
      generation,
      action,
    );
  }
  async function advanceVideo(direction: 1 | -1, ended = false) {
    if (!videoPlayer || (ended && sleepTimer.expired)) return;
    if (!ended) sleepTimer.resume();
    const generation = scope.current;
    const action = videoAction.current;
    await playVideo(await videoQueue.advance(videoPlayer, direction, ended), generation, action);
  }
  useEffect(() => {
    if (isWindows()) {
      void reconnectLastServer().finally(() => setLoading(false));
      return;
    }
    void api
      .restore()
      .then(setIdentity)
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) return;
        setError("Could not reach the server. Check that it is running and reload the page.");
      })
      .finally(() => setLoading(false));
  }, []);
  async function signOut() {
    activeSession.current = null;
    setSigningOut(true);
    scope.current++;
    setPlaying(null);
    setEditing(null);
    setIdentity(null);
    setChoosingViewers(false);
    clearBrowsing();
    void clearImageCache();
    show("Home", null, true);
    setBrowserSignIn(false);
    setChallenge(null);
    setPin("");
    const nativeServer = isWindows()
      ? servers.find((server) => server.origin === api.origin)
      : null;
    try {
      await api.signOut();
    } finally {
      try {
        if (nativeServer)
          await invoke("forget_credential", {
            serverId: nativeServer.server_id,
            origin: nativeServer.origin,
          });
      } finally {
        setSigningOut(false);
        setHiding(false);
        if (isWindows()) setServerChooser(true);
      }
    }
  }
  function openUnlock() {
    setError("");
    setUnlocking(true);
    if (identity?.pin) return;
    const generation = scope.current;
    void run(async () => {
      const restored = await api.restore();
      if (generation === scope.current) setIdentity(restored);
    });
  }
  const hide = useCallback(async () => {
    const generation = ++scope.current;
    sleepTimer.clear();
    setHiding(true);
    setPlaying(null);
    setEditing(null);
    remembered.current = {};
    setUnlocking(false);
    setPin("");
    setIdentity((value) => value && { ...value, unlocked: false, unlockedUntil: null });
    await api.lockProtected();
    const restored = await api.restore();
    if (generation === scope.current) {
      setIdentity(restored);
      setHiding(false);
    }
  }, [api, sleepTimer]);
  useEffect(() => {
    if (!identity?.unlocked) return;
    const visibility = () => {
      if (document.hidden) void run(hide);
    };
    const timeout = setTimeout(() => void run(hide), api.unlockRemainingMillis());
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [identity, api, hide, run]);
  const returnToViewers = useCallback(async () => {
    ++scope.current;
    sleepTimer.clear();
    setPlaying(null);
    setEditing(null);
    setUnlocking(false);
    setPartyOpen(false);
    setPin("");
    clearBrowsing();
    show("Home", null, true);
    await api.lockSession();
    setIdentity(null);
    setChoosingViewers(true);
  }, [api, clearBrowsing, show, sleepTimer]);
  const playback = Boolean(playing || queuePlayback || offlinePlaying);
  const signedIn = identity !== null;
  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(() => void loadPlayer().catch(() => undefined), playerPreloadDelay);
    return () => clearTimeout(timer);
  }, [signedIn]);
  useCurrentRelease(Boolean(identity) && !isWindows() && !activation && !playback);
  useEffect(() => {
    if (!identity?.shared || playback) return;
    let timer = setTimeout(() => void run(returnToViewers), sharedIdleMillis);
    const active = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void run(returnToViewers), sharedIdleMillis);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((name) => window.addEventListener(name, active, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, active));
    };
  }, [identity?.shared, identity?.sessionId, playback, returnToViewers, run]);
  useEffect(() => {
    if (!challenge) return;
    const generation = scope.current;
    devicePairing.start(
      api,
      challenge,
      async (authorization, beginSave) => {
        const restored = await viewerRequired(() =>
          api.useDeviceCredential(authorization.token, undefined, import.meta.env.DEV),
        );
        if (generation !== scope.current || !beginSave()) return;
        try {
          await invoke("save_credential", {
            serverId: authorization.serverId,
            origin: api.origin,
            token: api.deviceCredential(),
          });
        } catch (error) {
          throw typeof error === "string" ? new Error(error) : error;
        }
        if (generation !== scope.current) return;
        api.protectDeviceCredential(windowsDeviceVault(authorization.serverId, api.origin));
        if (restored) setIdentity(restored);
        else setChoosingViewers(true);
        setChallenge(null);
      },
      () => generation === scope.current,
    );
    return () => devicePairing.clear();
  }, [api, challenge, devicePairing]);
  useEffect(() => {
    if (
      !challenge ||
      !["denied", "expired", "failed", "cancelled"].includes(pairingState.phase) ||
      pairingState.error === null
    )
      return;
    setError(message(pairingState.error));
    setChallenge(null);
    setServerChooser(true);
  }, [challenge, pairingState]);
  function cancelBrowserSignIn() {
    scope.current++;
    api.forgetSession();
    setBrowserSignIn(false);
    setServerChooser(true);
  }
  async function retirePendingPairing() {
    const generation = ++scope.current;
    api.forgetSession();
    await devicePairing.cancel();
    if (generation !== scope.current) return;
    setChallenge(null);
    setServerChooser(true);
  }
  async function connectServer(
    origin: string,
    invitation?: ServerConnection["invitation"],
    expectedServerId?: string,
  ) {
    if (["saving", "cancelling"].includes(devicePairing.getSnapshot().phase)) return;
    if (!identity && challenge) {
      if (!servers.some((server) => server.origin === origin) && servers.length >= 64)
        throw new Error("Forget a saved address before adding another server.");
      await retirePendingPairing();
    }
    const generation = scope.current;
    const requestOrigin =
      !isWindows() &&
      (origin === window.location.origin ||
        (import.meta.env.DEV && origin === import.meta.env.DEV_SERVER_ORIGIN))
        ? ""
        : origin;
    const checked = { ...(await checkServer(requestOrigin || window.location.origin)), origin };
    if (generation !== scope.current) return;
    if (expectedServerId && checked.server_id !== expectedServerId)
      throw new Error(
        "Server identity does not match the discovered server. Search again or enter its URL.",
      );
    if (invitation && checked.server_id !== invitation.serverId)
      throw new Error("Server identity does not match this invitation. Ask for a new invitation.");
    if (invitation && !isWindows())
      throw new Error("Open this invitation in the Foxytail Windows or Android app.");
    const saved = servers.find((server) => server.origin === origin);
    if (saved && saved.server_id !== checked.server_id)
      throw new Error("Server identity changed. Forget this server before pairing again.");
    const updated = [
      ...servers.filter((server) => server.origin !== origin),
      { ...checked, name: saved?.name ?? checked.name },
    ];
    if (updated.length > 64)
      throw new Error("Forget a saved address before adding another server.");
    localStorage.setItem("foxytail.servers", JSON.stringify(updated));
    setSavedAddresses({ servers: updated, damaged: false });
    scope.current++;
    const connectedGeneration = scope.current;
    setError("");
    setPlaying(null);
    setEditing(null);
    clearBrowsing();
    show("Home", null, true);
    setIdentity(null);
    setChoosingViewers(false);
    setBrowserSignIn(false);
    setChallenge(null);
    api.forgetSession();
    const connected = new Api(requestOrigin);
    setApi(connected);
    if (isWindows()) {
      const saved = invitation
        ? null
        : await invoke<string | null>("read_credential", {
            serverId: checked.server_id,
            origin,
          });
      if (connectedGeneration !== scope.current) return;
      if (saved) {
        try {
          parseDeviceCredential(saved, checked.server_id);
          const restored = await viewerRequired(() =>
            connected.useDeviceCredential(
              saved,
              windowsDeviceVault(checked.server_id, origin),
              import.meta.env.DEV,
            ),
          );
          if (connectedGeneration !== scope.current) return;
          if (restored) setIdentity(restored);
          else setChoosingViewers(true);
          setServerChooser(false);
          return;
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error;
          await invoke("forget_credential", {
            serverId: checked.server_id,
            origin: checked.origin,
          });
          connected.forgetSession();
        }
      }
      if (connectedGeneration !== scope.current) return;
      if (invitation) {
        const pairing = await claimInvitation(connected, invitation, checked.server_id);
        if (connectedGeneration !== scope.current) return;
        setChallenge(pairing);
        setServerChooser(false);
        return;
      }
      setBrowserSignIn(true);
      setServerChooser(false);
      try {
        const restored = await signInWithBrowser(connected, origin, checked.server_id);
        if (connectedGeneration !== scope.current) return;
        if (restored) setIdentity(restored);
        else setChoosingViewers(true);
      } finally {
        if (connectedGeneration === scope.current) setBrowserSignIn(false);
      }
      return;
    }
    setServerChooser(false);
  }
  async function reconnectLastServer() {
    const last = savedAddresses.damaged ? undefined : servers.at(-1);
    try {
      if (
        last &&
        (await invoke<string | null>("read_credential", {
          serverId: last.server_id,
          origin: last.origin,
        }))
      ) {
        await connectServer(last.origin);
        return;
      }
    } catch (error) {
      setError(connectionFailure(error));
    }
    setServerChooser(true);
  }
  async function forgetServer(server: SavedServer) {
    if (["saving", "cancelling"].includes(devicePairing.getSnapshot().phase)) return;
    const currentOrigin = api.origin || window.location.origin;
    const current =
      currentOrigin === server.origin ||
      (!api.origin && import.meta.env.DEV && server.origin === import.meta.env.DEV_SERVER_ORIGIN);
    const pending = current && !identity && (browserSignIn || challenge !== null);
    if (pending && challenge) await retirePendingPairing();
    else if (pending) cancelBrowserSignIn();
    if (isWindows())
      await invoke("forget_credential", { serverId: server.server_id, origin: server.origin });
    if (current) {
      if (!pending) {
        scope.current++;
        api.forgetSession();
      }
      setIdentity(null);
      setPlaying(null);
      setEditing(null);
      setBrowserSignIn(false);
      setChallenge(null);
      clearBrowsing();
      show("Home", null, true);
    }
    const updated = servers.filter((value) => value.origin !== server.origin);
    localStorage.setItem("foxytail.servers", JSON.stringify(updated));
    setSavedAddresses({ servers: updated, damaged: false });
  }
  function renameServer(server: SavedServer, name: string) {
    const updated = renameSavedServer(servers, server, name, allowLocalHttp);
    localStorage.setItem("foxytail.servers", JSON.stringify(updated));
    setSavedAddresses({ servers: updated, damaged: false });
  }
  if (hiding)
    return (
      <main className="loading-page" aria-busy={!error}>
        <div className="stable-slot">
          <span data-shown={!error || undefined}>
            <Spinner label="Hiding protected libraries" large />
          </span>
          {error && (
            <p role="alert" data-shown>
              {error}
            </p>
          )}
        </div>
        <button onClick={() => void run(hide)}>Retry hide</button>
        <button onClick={() => void run(signOut)}>Sign out</button>
      </main>
    );
  if (
    loading ||
    signingOut ||
    (identity && (!appearanceSettled || features === null || signInSetup === null))
  )
    return (
      <main className="loading-page" aria-busy="true">
        <Brand />
        <Spinner label={signingOut ? "Signing out" : "Loading"} large />
      </main>
    );
  const assistant = features?.assistant === true;
  const speech = features?.speech === true;
  const browsing = Boolean(identity && !activation && !serverChooser);
  const leaveTo = (name: Screen, detail: string | null = null) => {
    if (name === screen && !route.detail && !detail) {
      window.scrollTo({ top: 0 });
      return;
    }
    void (async () => {
      if (!(await mayLeave())) return;
      navigate(
        {
          screen: name,
          detail,
          search: detail ? "" : name === screen ? route.search : (remembered.current[name] ?? ""),
        },
        { restart: !detail },
      );
      window.scrollTo(0, 0);
    })();
  };
  const returnTo = ({ route, origin }: Pane, list = screenNoun(route.screen)): ReturnTo => {
    const from = origin?.detail === route.detail ? origin?.screen : undefined;
    return {
      label: `Back to ${from ? screenNoun(from) : list}`,
      action: () => (from ? window.history.back() : back({ ...route, detail: null })),
    };
  };
  const offlineValue = offlineLibrary
    ? {
        library: offlineLibrary,
        owner,
        api: identity ? api : null,
        syncError: offlineSyncError,
        run,
        open: () => leaveTo("Offline"),
      }
    : null;
  return (
    <OfflineProvider value={offlineValue}>
      <UploadsProvider api={api} enabled={Boolean(browsing && identity?.admin)}>
        <div className={browsing ? "app app-connected" : "app"}>
          <AppChrome
            screen={
              screen === "Franchises"
                ? franchiseMedia(route.search) === "series"
                  ? "Series"
                  : "Movies"
                : screen
            }
            connected={browsing}
            admin={Boolean(identity?.admin)}
            child={Boolean(identity?.child)}
            settings={identity?.deviceSettings !== "unavailable"}
            offline={Boolean(owner)}
            assistant={assistant}
            navigate={(name) => leaveTo(name)}
            onSearch={() => setSearching(true)}
          >
            {browsing && identity && (
              <RemotePlaybackButton
                api={api}
                target={remoteTarget}
                choose={setRemoteTarget}
                onContinue={(receiver) => void run(() => continueHere(receiver))}
              />
            )}
            {browsing && identity && (
              <NotificationsButton
                key={`${identity.sessionId}:${identity.profileId}`}
                api={api}
                identity={identity}
                onOpen={openNotification}
                onPath={(path) => navigate(readRoute(new URL(path, window.location.origin)))}
              />
            )}
            {browsing && identity?.admin && <UploadButton api={api} identity={identity} />}
            {browsing && identity && (identity.shared || !identity.child) && (
              <button
                className="icon-button party-button"
                aria-label={identity.shared ? "Who’s watching" : "Watch party"}
                aria-pressed={identity.party.length > 0}
                onClick={() => (identity.shared ? void run(returnToViewers) : setPartyOpen(true))}
              >
                <Icon name="users" />
                {identity.party.length > 0 && (
                  <span className="party-count" aria-hidden="true">
                    {identity.party.length}
                  </span>
                )}
              </button>
            )}
            {browsing && identity?.adult && identity.ageLimit == null && (
              <ProtectedToggle
                api={api}
                unlocked={identity.unlocked}
                hide={() => void run(hide)}
                unlock={openUnlock}
              />
            )}
            {!identity && !serverChooser && (
              <button
                className="button-with-icon"
                aria-label="Change server"
                disabled={["saving", "cancelling"].includes(pairingState.phase)}
                onClick={() => {
                  if (["saving", "cancelling"].includes(devicePairing.getSnapshot().phase)) return;
                  const session = activeSession.current;
                  void run(async () => {
                    if (!(await mayLeave())) return;
                    if (session === activeSession.current) setServerChooser(true);
                  });
                }}
              >
                <Icon name="server" />
                <span className="app-action-label">Change server</span>
              </button>
            )}
            {identity && !browsing && (
              <button
                className="icon-button"
                aria-label="Sign out"
                onClick={() => void run(signOut)}
              >
                <Icon name="signOut" />
              </button>
            )}
          </AppChrome>
          {browsing && identity && (
            <Suspense fallback={null}>
              <CommandPalette
                api={api}
                open={searching}
                admin={identity.admin}
                child={identity.child}
                settings={identity.deviceSettings !== "unavailable"}
                shared={identity.shared}
                onOpenChange={setSearching}
                onNavigate={leaveTo}
                onOpenTitle={openTitle}
                onOpenDiscover={
                  identity.child
                    ? undefined
                    : (title, integration) => openDiscovered({ ...title, integration })
                }
                onAsk={assistant ? askAi : undefined}
                actions={[
                  ...(identity.adult
                    ? [
                        identity.unlocked
                          ? {
                              label: "Hide protected libraries",
                              icon: "lock" as const,
                              run: () => void run(hide),
                            }
                          : {
                              label: "Unlock protected libraries",
                              icon: "unlock" as const,
                              run: openUnlock,
                            },
                      ]
                    : []),
                  ...(identity.shared
                    ? []
                    : [
                        {
                          label: "Sign out",
                          icon: "signOut" as const,
                          run: () =>
                            void run(async () => {
                              if (await mayLeave()) await signOut();
                            }),
                        },
                      ]),
                ]}
              />
            </Suspense>
          )}
          {browsing && identity && partyOpen && (
            <Modal title="Watch party" steady="compact" onClose={() => setPartyOpen(false)}>
              <ViewerChoices
                api={api}
                initial={identity.party}
                submitLabel="Save"
                allowEmpty
                hint="Children watching with you limit titles to their age rating."
                empty={
                  <div className="empty-state viewer-empty">
                    <Icon name="users" />
                    <h2>No child accounts</h2>
                    {identity.admin && (
                      <button
                        className="primary"
                        onClick={() => {
                          setPartyOpen(false);
                          show("Settings", "users");
                        }}
                      >
                        Add a child account
                      </button>
                    )}
                  </div>
                }
                onChosen={(updated) => {
                  ++scope.current;
                  clearBrowsing();
                  setIdentity(updated);
                  setPartyOpen(false);
                }}
              />
            </Modal>
          )}
          {browsing && unlocking && (
            <Modal
              title="Unlock protected libraries"
              className="unlock-modal"
              initialFocus={pinInput}
              busy={unlockBusy}
              onClose={() => {
                setUnlocking(false);
                setPin("");
                setError("");
              }}
            >
              {!identity?.pin ? (
                <div className="unlock-setup">
                  <p>Set a PIN to unlock protected libraries.</p>
                  {!identity?.shared && (
                    <button
                      className="primary"
                      onClick={() => {
                        setUnlocking(false);
                        leaveTo("Settings", "account");
                      }}
                    >
                      Set PIN
                    </button>
                  )}
                </div>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (unlockBusy) return;
                    setUnlockBusy(true);
                    void run(async () => {
                      await unlock_protected_content(api, { pin });
                      setIdentity(await api.restore());
                      setUnlocking(false);
                      setPin("");
                    }).finally(() => setUnlockBusy(false));
                  }}
                >
                  <label>
                    PIN
                    <input
                      ref={pinInput}
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={12}
                      value={pin}
                      onChange={(event) => setPin(event.target.value)}
                      required
                      disabled={unlockBusy}
                    />
                  </label>
                  {error && <ErrorNotice message={error} />}
                  <button className="primary" disabled={unlockBusy}>
                    {unlockBusy && <Spinner />}
                    Unlock
                  </button>
                </form>
              )}
            </Modal>
          )}
          <LoadFailures value={loadFailures}>
            <div className="app-content">
              {isWindows() && api.origin && (
                <WindowsUpdates
                  key={api.origin}
                  origin={api.origin}
                  playback={playback}
                  watching={Boolean(offlinePlaying || (playing && playing.kind !== "music"))}
                  stopPlayback={() => {
                    setPlaying(null);
                    setQueuePlayback(null);
                  }}
                  mayLeave={mayLeave}
                />
              )}
              {error &&
                !unlocking &&
                (identity || browserSignIn || challenge) &&
                (!challenge || pairingState.error === null) &&
                !serverChooser &&
                (!playing || playing.kind === "music") &&
                !editing && <ErrorNotice message={error} dismiss={() => setError("")} />}
              <Toasts />
              <PageTransition
                key={
                  offlineMode
                    ? "offline"
                    : serverChooser
                      ? "servers"
                      : identity
                        ? "app"
                        : choosingViewers
                          ? "viewers"
                          : challenge
                            ? "pair"
                            : browserSignIn
                              ? "browser-sign-in"
                              : "sign-in"
                }
              >
                {offlineMode && offlineLibrary && storedOwner ? (
                  <main id="main-content" className="offline-standalone" tabIndex={-1}>
                    <div className="detail-navigation">
                      <button
                        className="media-back button-with-icon"
                        onClick={() => setOfflineMode(false)}
                      >
                        <Icon name="back" />
                        Connect to server
                      </button>
                    </div>
                    <ScreenLoader>
                      <OfflineScreen
                        library={offlineLibrary}
                        owner={storedOwner}
                        api={null}
                        syncError=""
                        wifiSetting={false}
                        editableSettings
                        run={run}
                        onPlay={(entry, queue) => setOfflinePlaying({ entry, queue })}
                      />
                    </ScreenLoader>
                  </main>
                ) : serverChooser ? (
                  <ServerChooser
                    defaultOrigin={
                      api.origin ||
                      (import.meta.env.DEV
                        ? import.meta.env.DEV_SERVER_ORIGIN
                        : isWindows()
                          ? ""
                          : window.location.origin)
                    }
                    allowLocalHttp={allowLocalHttp}
                    busy={["saving", "cancelling"].includes(pairingState.phase)}
                    initialError={error}
                    servers={servers}
                    savedAddressesDamaged={savedAddresses.damaged}
                    onResetAddresses={() => {
                      localStorage.removeItem("foxytail.servers");
                      setSavedAddresses({ servers: [], damaged: false });
                    }}
                    onConnect={connectServer}
                    onForget={forgetServer}
                    onRename={renameServer}
                    onOffline={storedDownloads ? () => setOfflineMode(true) : undefined}
                    onCancel={
                      !isWindows() || identity || challenge
                        ? () => setServerChooser(false)
                        : undefined
                    }
                  />
                ) : !identity && challenge ? (
                  <main id="main-content" className="connection-page" tabIndex={-1}>
                    <section className="connection-card pairing-card">
                      <h1>Pair device</h1>
                      {pairingState.error !== null && (
                        <ErrorNotice message={message(pairingState.error)} />
                      )}
                      <div className="pairing-progress">
                        {pairingState.phase === "cancelling" ? (
                          <Spinner label="Cancelling pairing" />
                        ) : pairingState.phase === "saving" ||
                          pairingState.phase === "connecting" ? (
                          <Spinner label="Connecting" />
                        ) : pairingState.phase === "retry" ? (
                          <button onClick={() => void devicePairing.retry()}>
                            Retry connection
                          </button>
                        ) : pairingState.phase === "cancel_retry" ? null : (
                          <>
                            <p className="pairing-code">{challenge.user_code}</p>
                            <p>Waiting for approval</p>
                          </>
                        )}
                      </div>
                      <button
                        disabled={
                          pairingState.phase === "saving" || pairingState.phase === "cancelling"
                        }
                        onClick={() => void run(retirePendingPairing)}
                      >
                        <StableLabel
                          value={
                            pairingState.phase === "cancel_retry"
                              ? "Retry cancellation"
                              : "Cancel pairing"
                          }
                          options={["Cancel pairing", "Retry cancellation"]}
                        />
                      </button>
                    </section>
                  </main>
                ) : !identity && browserSignIn ? (
                  <main id="main-content" className="connection-page" tabIndex={-1}>
                    <section className="connection-card">
                      <h1>Sign in</h1>
                      <Spinner label="Waiting for your browser" />
                      <button onClick={cancelBrowserSignIn}>Cancel</button>
                    </section>
                  </main>
                ) : !identity && choosingViewers ? (
                  <WhoIsWatching
                    api={api}
                    onChosen={(chosen) => {
                      setError("");
                      setChoosingViewers(false);
                      setIdentity(chosen);
                    }}
                  />
                ) : !identity ? (
                  <ScreenLoader>
                    <AccountSignIn
                      api={api}
                      error={error}
                      onAuthenticated={(identity) => {
                        setError("");
                        setIdentity(identity);
                      }}
                    />
                  </ScreenLoader>
                ) : signInSetup ? (
                  <ScreenLoader>
                    <SignInSetup onDone={() => setSignInSetup(false)} />
                  </ScreenLoader>
                ) : activation ? (
                  <Activation
                    api={api}
                    identity={identity}
                    run={run}
                    initialCode={activationCode}
                  />
                ) : (
                  <main id="main-content" tabIndex={-1}>
                    <ScreenTitle screen={screen} />
                    {panes.map((pane) => {
                      const { route } = pane;
                      const { screen } = route;
                      return (
                        <KeptScreen
                          key={`${identity.sessionId}:${identity.profileId}:${identity.unlocked}:${identity.party.join()}:${pane.id}`}
                          active={pane === current}
                        >
                          {screen === "Home" && (
                            <Home
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              identity={identity}
                              run={run}
                              version={homeVersion}
                              playItem={playItem}
                              playSeries={(series, from) =>
                                void run(() => startVideo(series, from))
                              }
                              openTitle={openTitle}
                              show={show}
                              onEdit={setEditing}
                              assistant={assistant}
                              voice={speech}
                              ask={askAi}
                            />
                          )}
                          {screen === "Ask AI" && (
                            <AskAi
                              key={`${identity.profileId}:${identity.unlocked}:${route.search}`}
                              api={api}
                              identity={identity}
                              run={run}
                              initialQuestion={new URLSearchParams(route.search).get("q") ?? ""}
                              initialSpoken={new URLSearchParams(route.search).get("voice") === "1"}
                              voice={speech}
                              openTitle={openTitle}
                              playMovie={playMovieById}
                              playSeries={(id) => startVideo(id)}
                              playMusic={startMusic}
                              openDiscovered={openDiscovered}
                            />
                          )}
                          {screen === "Discover" && (
                            <Discover
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              identity={identity}
                              run={run}
                              route={route}
                              onRoute={(next, replace) =>
                                navigate({ screen: "Discover", ...next }, { replace })
                              }
                              openTitle={openTitle}
                              playTitle={playTitle}
                              openPerson={openPerson}
                              openRequests={() =>
                                navigate({ screen: "Requests", detail: null, search: "" })
                              }
                              openSettings={(page) =>
                                navigate({ screen: "Settings", detail: page ?? null, search: "" })
                              }
                              openLibrary={(target, query) =>
                                navigate({
                                  screen: target,
                                  detail: null,
                                  search:
                                    target === "Books" ? bookSearch(query, defaultBookFilters) : "",
                                })
                              }
                            />
                          )}
                          {screen === "Coming up" && (
                            <ComingUp
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              run={run}
                              openTitle={openTitle}
                              openDiscovered={openDiscovered}
                              discover={() =>
                                navigate({
                                  screen: "Discover",
                                  detail: null,
                                  search: searchString({ kind: "series" }),
                                })
                              }
                            />
                          )}
                          {screen === "People" && route.detail && (
                            <Person
                              key={`${identity.profileId}:${identity.unlocked}:${route.detail}`}
                              api={api}
                              identity={identity}
                              name={route.detail}
                              run={run}
                              back={returnTo(pane)}
                              openTitle={openTitle}
                              playTitle={playTitle}
                              openDiscovered={openDiscovered}
                              openRequests={() => show("Requests")}
                            />
                          )}
                          {screen === "Requests" && (
                            <Requests
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              identity={identity}
                              run={run}
                              play={playItem}
                              openTitle={openTitle}
                              openDiscovered={openDiscovered}
                              discover={() =>
                                navigate({ screen: "Discover", detail: null, search: "" })
                              }
                            />
                          )}
                          {screen === "Series" && (
                            <Television
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              admin={identity.admin}
                              child={identity.child}
                              run={run}
                              play={playItem}
                              queue={videoQueue}
                              playNext={startVideo}
                              route={route}
                              onRoute={(next, replace) =>
                                navigate({ screen: "Series", ...next }, { replace })
                              }
                              back={returnTo(pane)}
                              openFranchise={(id) =>
                                navigate({
                                  screen: "Franchises",
                                  detail: id,
                                  search: seriesFranchises,
                                })
                              }
                              playFranchise={playFranchise}
                              openFranchises={() =>
                                navigate({
                                  screen: "Franchises",
                                  detail: null,
                                  search: seriesFranchises,
                                })
                              }
                              openPerson={openPerson}
                              manage={(page) => show("Settings", page)}
                            />
                          )}
                          {screen === "Franchises" && (
                            <Franchises
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              identity={identity}
                              run={run}
                              media={franchiseMedia(route.search)}
                              selected={route.detail}
                              onOpen={(id) =>
                                navigate({ screen: "Franchises", detail: id, search: route.search })
                              }
                              back={returnTo(pane)}
                              onLibrary={() =>
                                show(
                                  franchiseMedia(route.search) === "series" ? "Series" : "Movies",
                                )
                              }
                              openTitle={openTitle}
                              playTitle={playTitle}
                              playFranchise={playFranchise}
                              openDiscovered={openDiscovered}
                            />
                          )}
                          {screen === "Movies" && (
                            <Movies
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              admin={identity.admin}
                              run={run}
                              play={playMovie}
                              route={route}
                              onRoute={(next, replace) =>
                                navigate({ screen: "Movies", ...next }, { replace })
                              }
                              back={returnTo(pane)}
                              openFranchise={(id) => show("Franchises", id)}
                              playFranchise={playFranchise}
                              openFranchises={() => show("Franchises")}
                              openPerson={openPerson}
                              playbackOpen={Boolean(playing)}
                              manage={(page) => show("Settings", page)}
                            />
                          )}
                          {screen === "Music" && (
                            <Music
                              admin={identity.admin}
                              key={identity.profileId}
                              api={api}
                              run={run}
                              mayLeave={mayLeave}
                              queue={musicQueue}
                              detail={musicDetail(route.detail)}
                              onDetail={(detail) =>
                                show("Music", detail && musicDetailPath(detail))
                              }
                              back={returnTo(
                                pane,
                                `${musicDetail(route.detail)?.kind ?? "album"}s`,
                              )}
                              play={startMusic}
                              resume={() => {
                                const state = musicQueue.getSnapshot().queue;
                                return remoteTarget
                                  ? startMusic(state.items, state.position)
                                  : playQueued(state.items[state.position] ?? null, scope.current);
                              }}
                              clear={async () => {
                                await musicQueue.clear();
                                if (queuePlayback === "music") {
                                  sleepTimer.clear();
                                  setPlaying(null);
                                }
                              }}
                            />
                          )}
                          {screen === "Books" && (
                            <Books
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              identity={identity}
                              run={run}
                              route={route}
                              onRoute={(next, replace) =>
                                navigate({ screen: "Books", ...next }, { replace })
                              }
                              back={returnTo(pane)}
                              readRemotely={
                                remoteTarget
                                  ? (book) =>
                                      playRemotely(remoteTarget, { type: "book", bookId: book })
                                  : null
                              }
                              manage={(page) => show("Settings", page)}
                              findBooks={(category) =>
                                navigate({
                                  screen: "Discover",
                                  detail: null,
                                  search: searchString({
                                    kind: "books",
                                    category: category || null,
                                  }),
                                })
                              }
                            />
                          )}
                          {screen === "YouTube" && YouTube && !identity.child && (
                            <YouTube
                              key={identity.profileId}
                              api={api}
                              identity={identity}
                              run={run}
                              detail={route.detail}
                              search={route.search}
                              onRoute={(next, replace) =>
                                navigate({ screen: "YouTube", ...next }, { replace })
                              }
                              openSettings={() => show("Settings", "youtube")}
                            />
                          )}
                          {screen === "Downloads" && identity.admin && (
                            <Downloads
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              run={run}
                              configure={() => show("Settings", "downloader")}
                              openDiscovered={openDiscovered}
                              onError={playbackError}
                            />
                          )}
                          {screen === "Offline" && offlineLibrary && owner && (
                            <DeviceSettingsProvider value={deviceSettings}>
                              <OfflineScreen
                                library={offlineLibrary}
                                owner={owner}
                                api={api}
                                syncError={offlineSyncError}
                                wifiSetting={false}
                                editableSettings={identity.deviceSettings === "open"}
                                run={run}
                                onPlay={(entry, queue) => setOfflinePlaying({ entry, queue })}
                              />
                            </DeviceSettingsProvider>
                          )}
                          {screen === "Collections" && (
                            <Collections
                              key={`${identity.profileId}:${identity.unlocked}`}
                              api={api}
                              run={run}
                              open={openSaved}
                              opened={route.detail}
                              onDetail={(detail, replace) => show("Collections", detail, replace)}
                              back={returnTo(pane)}
                            />
                          )}
                          {screen === "Settings" && (
                            <DeviceSettingsProvider value={deviceSettings}>
                              <Settings
                                changeServer={() =>
                                  void run(async () => {
                                    if (!(await mayLeave())) return;
                                    const session = activeSession.current;
                                    if (identity.unlocked) await hide();
                                    if (session === activeSession.current) setServerChooser(true);
                                  })
                                }
                                signOut={() =>
                                  void run(async () => {
                                    if (await mayLeave()) await signOut();
                                  })
                                }
                                page={route.detail}
                                onPage={(page, replace) => show("Settings", page, replace)}
                                onBack={() =>
                                  back({ screen: "Settings", detail: null, search: "" })
                                }
                                key={`${identity.profileId}:${identity.unlocked}`}
                                api={api}
                                identity={identity}
                                run={run}
                                onIdentity={setIdentity}
                              />
                            </DeviceSettingsProvider>
                          )}
                        </KeptScreen>
                      );
                    })}
                  </main>
                )}
              </PageTransition>
            </div>
          </LoadFailures>
          {editing && identity?.admin && (
            <Suspense fallback={null}>
              <MetadataEditor
                onArtworkChange={async () => setHomeVersion((value) => value + 1)}
                key={`${editing.id}:${identity.profileId}:${identity.unlocked}`}
                api={api}
                item={editing}
                run={run}
                error={error}
                onClose={() => {
                  setEditing(null);
                  setHomeVersion((value) => value + 1);
                }}
              />
            </Suspense>
          )}
          {playing && identity && (
            <Suspense fallback={null}>
              <Player
                key={`${playing.id}:${playerGeneration}`}
                api={api}
                item={playing}
                file={playingFile}
                onClose={() => {
                  videoQueue.stop();
                  videoAction.current++;
                  setVideoPlayer(null);
                  setQueuePlayback(null);
                  setPlaying(null);
                  lyrics.clear();
                  sleepTimer.clear();
                  setHomeVersion((value) => value + 1);
                }}
                onError={playbackError}
                onHide={() => void run(hide)}
                lyrics={lyrics}
                sleepTimer={sleepTimer}
                watching={watching}
                upNext={
                  queuePlayback === "television" && videoQueueState.queue?.next
                    ? episodeLabel(videoQueueState.queue.next)
                    : undefined
                }
                onSession={queuePlayback === "television" ? attachVideo : undefined}
                onEnded={
                  queuePlayback === "television"
                    ? () => advanceVideo(1, true)
                    : queuePlayback === "music"
                      ? () => advanceMusic(1, true)
                      : undefined
                }
                onNext={
                  queuePlayback === "television"
                    ? () => advanceVideo(1)
                    : queuePlayback === "music"
                      ? () => advanceMusic(1)
                      : undefined
                }
                onPrevious={
                  queuePlayback === "television"
                    ? () => advanceVideo(-1)
                    : queuePlayback === "music"
                      ? () => advanceMusic(-1)
                      : undefined
                }
              />
            </Suspense>
          )}
          {identity && !identity.shared && (
            <ApprovalPrompt api={api} identity={identity} onIdentity={setIdentity} />
          )}
          {offlinePlaying && offlineLibrary && (
            <ScreenLoader>
              <OfflinePlayer
                key={offlinePlaying.entry.item_id}
                library={offlineLibrary}
                entry={offlinePlaying.entry}
                queue={offlinePlaying.queue}
                onClose={() => setOfflinePlaying(null)}
                onError={playbackError}
              />
            </ScreenLoader>
          )}
        </div>
      </UploadsProvider>
    </OfflineProvider>
  );
}
