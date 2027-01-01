import { showDialog } from "./ConfirmDialog";
import { AppearanceDialog } from "./AppearanceDialog";
import { AmbientDialog } from "./settings/ambient/AmbientDialog";
import { ErrorNotice } from "./Notices";
import { useWindowDimensions } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useProfileAppearance, useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { useCallback, useEffect, useState, useRef, useMemo, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  ToastAndroid,
  View,
  useTVEventHandler,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Api,
  ApiError,
  get_item,
  checkServer,
  control_playback,
  savedServers,
  renameSavedServer,
  serverConnection,
  serverConnectionFromQr,
  deviceChallenge,
  invitationChallenge,
  parseDeviceCredential,
  type DeviceChallenge,
  type SavedServer,
  type ServerConnection,
  serverCapabilities,
  claim_device_invitation,
  unlock_protected_content,
} from "@foxytail/sdk";
import type {
  Identity,
  Item,
  CollectionChoice,
  MoviePlaybackInput,
  RemoteCommand,
  RemoteReceiver,
} from "@foxytail/contracts";
import Media from "./specs/NativeMedia";
import Speech from "./specs/NativeSpeech";
import { nativeTransport } from "./transport";
import { signInWithBrowser } from "./browserSignIn";
import { Button, IconButton } from "./controls";
import { ThemedModal } from "./ThemedModal";
import { Requests } from "./Requests";
import { Downloads } from "./Downloads";
import type { NzbFile } from "./NzbUpload";
import { Music } from "./Music";
import { Television } from "./Television";
import { Collections } from "./Collections";
import { ComingUp } from "./ComingUp";
import { Franchises } from "./Franchises";
import { AskAi } from "./AskAi";
import { distribution } from "./distribution";
import { preparePlan, useOpenPlan } from "./plan/usePlan";
import { Movies } from "./Movies";
import { Home } from "./Home";
import { Books } from "./Books";
import { Discover } from "./Discover";
import { DiscoverProvider } from "./discover/DiscoverProvider";
import { DiscoverTitlePage } from "./discover/DiscoverTitlePage";
import {
  Movies as MovieLibrary,
  MusicQueue,
  TelevisionLibrary,
  VideoQueue,
  DevicePairing,
  OfflineLibrary,
  message,
  notificationTitle,
  offlineOwner,
  receiveRemoteCommands,
  remoteSeriesStart,
  reportPlayback,
  takeOverPlayback,
  type DiscoverKind,
  type NotificationTarget,
  type TitleTarget,
  type VideoQueueStart,
} from "@foxytail/features";
import { Offline } from "./Offline";
import { nativeCapabilities, nativeOfflineStore } from "./offline/nativeStore";
import { useDeviceSettingsSync } from "./deviceSettingsSync";
import { DeviceSettingsProvider } from "./deviceSettingsContext";
import { OfflineProvider } from "./offline/OfflineContext";
import { useVideoPlayback } from "./useVideoPlayback";
import { musicPlaybackSnapshot, videoSnapshot } from "./playbackSnapshot";
import { NowPlaying } from "./NowPlaying";
import { NotificationsButton } from "./notifications/Notifications";
import { Person } from "./Person";
import { Connection } from "./Connection";
import { Credits } from "./Credits";
import {
  AppHeader,
  Navigation,
  tabLabel,
  type NavigationLayout,
  useNavigationLayout,
  type AccountAction,
  type NativeTab,
} from "./Navigation";
import { LauncherActions } from "./launcher/LauncherActions";
import { useDeviceEvent } from "./useDeviceEvent";
import { ProtectedToggle } from "./ProtectedToggle";
import { Settings, type SettingsPage } from "./Settings";
import { storedCredentials, type StoredCredential } from "./storedCredentials";
import { ViewerChoices, WhoIsWatching } from "./ViewerPicker";
import { BrowsingMemory } from "./browsingMemory";
import { KeptScreen, WarmScreen } from "./KeptScreen";
import { LoadFailures } from "./LoadRetry";
import { measureContent } from "./contentWidth";
import { coversTab, useTrail, type Place } from "./useTrail";
import type { ReturnTo } from "./useBack";
import { RemotePlaybackButton } from "./RemotePlayback";
import { readPlayback, type StartedSeries } from "./remoteReceiver";
import { Uploads } from "./uploads/Uploads";

const startupAttempts = 4;
const startupRetryMillis = 1500;

const titleTabs: Record<TitleTarget["type"], NativeTab> = {
  movie: "movies",
  series: "series",
  book: "books",
  release: "music",
};

const navigationSide = {
  sidebar: "row-reverse",
  tabs: "column-reverse",
  bar: "column",
} as const satisfies Record<NavigationLayout, string>;

const sharedIdleMillis = 10 * 60 * 1000;
const deviceClient = Platform.isTV ? "foxytail-tv" : "foxytail-android";
const noSubscription = () => () => undefined;
const notRequired = () => false;

async function viewerRequired(restore: () => Promise<Identity>): Promise<Identity | null> {
  try {
    return await restore();
  } catch (error) {
    if (error instanceof ApiError && error.code === "session_locked") return null;
    throw error;
  }
}

export function App() {
  const [appearance, setAppearance] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [ambient, setAmbient] = useState(false);
  const { width } = useWindowDimensions();
  const styles = useAppStyles();
  const { theme } = useTheme();
  const palette = usePalette();
  const layout = useNavigationLayout();
  const scope = useRef(0);
  const [origin, setOrigin] = useState("");
  const [invitation, setInvitation] = useState<ServerConnection["invitation"]>(undefined);
  const [serverId, setServerId] = useState("");
  const [servers, setServers] = useState<SavedServer[]>([]);
  const [serversLoaded, setServersLoaded] = useState(false);
  const [serverStoreFailed, setServerStoreFailed] = useState(false);
  const updateServer = servers.at(-1)?.origin;
  useEffect(() => distribution.appUpdates?.watchAppUpdates(updateServer), [updateServer]);
  const updateRequired = useSyncExternalStore(
    distribution.appUpdates?.subscribe ?? noSubscription,
    distribution.appUpdates?.updateRequired ?? notRequired,
  );
  const serverRead = useRef(0);
  const connectionBusy = useRef(false);
  const [connecting, setConnecting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [updatingSession, setUpdatingSession] = useState(false);
  const [api, setApi] = useState<Api | null>(null);
  const [challenge, setChallenge] = useState<DeviceChallenge | null>(null);
  const [browserSignIn, setBrowserSignIn] = useState<AbortController | null>(null);
  const [choosingViewers, setChoosingViewers] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const devicePairing = useMemo(() => new DevicePairing(), []);
  const pairingState = useSyncExternalStore(devicePairing.subscribe, devicePairing.getSnapshot);
  const [identity, setIdentity] = useState<Identity | null>(null);
  useProfileAppearance(identity ? api : null, identity?.profileId ?? null);
  const [privateLease, setPrivateLease] = useState("");
  const privacySequence = useRef(0);
  const privateLeaseRef = useRef("");
  const privateUnlocked = useRef(false);
  const activeProfile = useRef<string | null>(null);
  const activeSession = useRef<string | null>(null);
  const [pickedNzb, setPickedNzb] = useState<{
    file: NzbFile;
    profile: string;
    server: string;
    origin: string;
    requiresUnlock: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [hiding, setHiding] = useState(false);
  const [query, setQuery] = useState("");
  const playIntent = useRef(0);
  const [starting, setStarting] = useState<number | null>(null);
  const { trail, current, start, visit, back, chooseFranchise, closeTitles } = useTrail();
  const tab = current.tab;
  const [discoverKept, setDiscoverKept] = useState(false);
  const [discoverStart, setDiscoverStart] = useState<{
    kind: DiscoverKind;
    request: number;
  } | null>(null);
  const discovering = tab === "discover" && !coversTab(current);
  if (discovering && !discoverKept) setDiscoverKept(true);
  const [settingsPage, setSettingsPage] = useState<SettingsPage | null>(null);
  const [assistant, setAssistant] = useState(false);
  const [voice, setVoice] = useState(false);
  useEffect(() => {
    setAssistant(false);
    setVoice(false);
    if (!api || !identity) return;
    let active = true;
    serverCapabilities(api).then(
      async (capabilities) => {
        if (!active) return;
        setAssistant(capabilities.assistant);
        const microphone = capabilities.speech && (await Speech.available());
        if (active) setVoice(microphone);
      },
      () => active && setAssistant(false),
    );
    return () => {
      active = false;
    };
  }, [api, identity?.sessionId, identity?.profileId]);
  const [offlineLibrary] = useState(
    () => new OfflineLibrary(nativeOfflineStore, nativeCapabilities),
  );
  const [offlineMode, setOfflineMode] = useState(false);
  const [storedOwner, setStoredOwner] = useState<string | null>(null);
  const offlineSnapshot = useSyncExternalStore(
    offlineLibrary.subscribe,
    offlineLibrary.getSnapshot,
  );
  useEffect(() => offlineLibrary.watch(), [offlineLibrary]);
  useEffect(() => {
    void Media.offlineOwner().then(setStoredOwner);
  }, []);
  const [browsingSession, setBrowsingSession] = useState(0);
  const browsingScope =
    identity && serverId ? JSON.stringify([serverId, identity.accountId, identity.profileId]) : "";
  const browsingMemory = useMemo(
    () => new BrowsingMemory(browsingScope),
    [browsingScope, browsingSession],
  );
  const [askQuestion, setAskQuestion] = useState<string | null>(null);
  const [remoteTarget, setRemoteTarget] = useState<RemoteReceiver | null>(null);
  const [remoteReading, setRemoteReading] = useState<{
    book: string;
    request: number;
  } | null>(null);
  const libraries = useMemo(
    () =>
      api && identity
        ? { movies: new MovieLibrary(api), series: new TelevisionLibrary(api, identity.admin) }
        : null,
    [api, identity?.sessionId, identity?.profileId, identity?.unlocked, identity?.admin],
  );
  const openTab = useCallback(
    (...destination: Parameters<typeof start>) => {
      setSettingsPage(null);
      setRemoteReading(null);
      libraries?.movies.close();
      libraries?.series.close();
      start(...destination);
    },
    [libraries, start],
  );
  const selectTab = useCallback((value: NativeTab) => openTab(value), [openTab]);
  useOpenPlan(() => {
    selectTab("settings");
    setSettingsPage("plan");
  });
  const leaveTab = useRef<(() => boolean) | null>(null);
  useEffect(() => {
    leaveTab.current =
      identity && (trail.length > 1 || tab !== "home")
        ? () => {
            if (trail.length > 1) back();
            else selectTab("home");
            return true;
          }
        : null;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => leaveTab.current?.() ?? false,
    );
    return () => subscription.remove();
  }, []);
  const clearBrowsing = useCallback(() => {
    setPickedNzb(null);
    setCreditsOpen(false);
    setQuery("");
    libraries?.movies.close();
    libraries?.series.close();
    start("home");
    setDiscoverKept(false);
    setBrowsingSession((session) => session + 1);
  }, [libraries, start]);
  const musicClient = useMemo(
    () => (api && identity ? api.sessionClient() : null),
    [api, identity?.sessionId, identity?.profileId, identity?.permissionsVersion],
  );
  const musicQueue = useMemo(
    () => (musicClient ? new MusicQueue(musicClient) : null),
    [musicClient],
  );
  useEffect(() => () => musicClient?.forgetSession(), [musicClient]);
  const videoQueue = useMemo(
    () => (api && identity ? new VideoQueue(api) : null),
    [api, identity?.profileId, identity?.unlocked],
  );
  const [loadFailures, setLoadFailures] = useState(0);
  const run = useCallback(async (work: () => Promise<void>) => {
    const generation = scope.current;
    setError("");
    try {
      await work();
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.code === "session_changed" ||
          (error.code === "sign_in_required" && generation !== scope.current))
      )
        return;
      setError(message(error));
      setLoadFailures((count) => count + 1);
    }
  }, []);
  const reportBackground = useCallback(
    (failure: unknown) =>
      void run(async () => {
        throw failure;
      }),
    [run],
  );
  const deviceSettings = useDeviceSettingsSync(
    identity ? api : null,
    identity?.sessionId ?? null,
    offlineLibrary,
    reportBackground,
  );
  useEffect(() => {
    if (!identity || !serverId) return;
    const owner = offlineOwner(serverId, identity.accountId);
    setStoredOwner(owner);
    void Media.setOfflineOwner(owner).catch((failure) => setError(message(failure)));
  }, [identity?.accountId, serverId]);
  useEffect(() => {
    if (!identity || !api || !serverId) return;
    return offlineLibrary.keepInSync(api, offlineOwner(serverId, identity.accountId), (failure) => {
      if (failure instanceof ApiError && failure.status !== 401) setError(message(failure));
    });
  }, [offlineLibrary, api, identity?.accountId, serverId]);
  const playbackError = useCallback(
    (error: unknown) =>
      setError(error instanceof Error ? error.message : "Playback progress failed"),
    [],
  );
  useEffect(() => {
    let active = true;
    void Media.canScanServerCode().then(
      (available) => {
        if (active) setCanScan(available);
      },
      (error: unknown) => {
        if (active) setError(message(error));
      },
    );
    return () => {
      active = false;
    };
  }, []);
  const reloadServers = useCallback(async () => {
    const generation = ++serverRead.current;
    setServersLoaded(false);
    try {
      const saved = savedServers(JSON.parse(await Media.listServers()));
      if (generation !== serverRead.current) return;
      setServers(saved);
      setServerStoreFailed(false);
      setServersLoaded(true);
    } catch (error) {
      if (generation !== serverRead.current) return;
      setServerStoreFailed(true);
      setServersLoaded(true);
      throw error;
    }
  }, []);
  useEffect(() => {
    void run(reloadServers);
    return () => {
      serverRead.current++;
    };
  }, [reloadServers, run]);
  const [resuming, setResuming] = useState(true);
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !serversLoaded) return;
    resumed.current = true;
    const last = serverStoreFailed ? undefined : servers.at(-1);
    void run(async () => {
      if (last) await resumeServer(last);
    }).finally(() => setResuming(false));
  }, [servers, serversLoaded, serverStoreFailed, run]);
  const unreachableServer = useRef<SavedServer | null>(null);
  async function resumeServer(last: SavedServer) {
    const stored = storedCredentials(await Media.listCredentials(last.server_id, last.origin));
    if (!stored.length) return;
    for (let attempt = 1; ; attempt++) {
      try {
        await connect(last.origin, last.server_id);
        return;
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        if (attempt === startupAttempts) {
          unreachableServer.current = last;
          throw error;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, attempt * startupRetryMillis));
      }
    }
  }
  useDeviceEvent("foxytailNetwork", () => {
    const last = unreachableServer.current;
    unreachableServer.current = null;
    if (
      !last ||
      identity ||
      challenge ||
      browserSignIn ||
      connectionBusy.current ||
      !servers.some(
        (server) => server.server_id === last.server_id && server.origin === last.origin,
      )
    )
      return;
    void run(() => resumeServer(last));
  });
  const video = useVideoPlayback(api, identity, playbackError);
  useEffect(() => {
    if (!api) return;
    return api.subscribeSessionInvalidation((reason) => {
      if (activeProfile.current === null) return;
      const session = activeSession.current;
      const generation = ++scope.current;
      playIntent.current++;
      privateUnlocked.current = false;
      activeProfile.current = null;
      activeSession.current = null;
      clearBrowsing();
      setIdentity(null);
      setApi(null);
      setChallenge(null);
      setHiding(false);
      setError(
        reason === "expired"
          ? "Session expired. Connect again."
          : "Session changed. Connect again.",
      );
      const clearing = Media.setProtectedScope(false, 0, privateLeaseRef.current);
      privateLeaseRef.current = "";
      setPrivateLease("");
      void Promise.all([
        clearing,
        Media.stop(),
        session ? Media.forgetCredential(serverId, session) : undefined,
      ]).catch((error) => {
        if (generation === scope.current) setError(message(error));
      });
    });
  }, [api, serverId, clearBrowsing]);
  useEffect(() => {
    if (api && identity) void preparePlan(api);
  }, [api, identity?.sessionId]);
  useEffect(() => {
    if (!api || !identity) return;
    let disposed = false;
    let checking = false;
    const check = () => {
      if (disposed || checking || AppState.currentState !== "active") return;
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
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      disposed = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, [api, identity?.sessionId]);
  useEffect(() => {
    setPickedNzb(null);
  }, [api, identity?.profileId]);
  useEffect(() => {
    setRemoteTarget(null);
  }, [api, identity?.sessionId, identity?.profileId]);
  const startedSeries = useRef<StartedSeries | null>(null);
  const remoteCommand = useRef<(command: RemoteCommand) => Promise<void>>(async () => undefined);
  useEffect(() => {
    remoteCommand.current = handleRemoteCommand;
  });
  useEffect(() => {
    if (!Platform.isTV || Platform.OS !== "android" || !api || !identity) return;
    const stopReporting = reportPlayback(
      api,
      readPlayback(api, Media.playerState, () => startedSeries.current),
      Media.delay,
    );
    const stopReceiving = receiveRemoteCommands(
      api,
      Platform.constants.Model,
      (command) => remoteCommand.current(command),
      (failure) => {
        if (
          failure instanceof ApiError &&
          ["session_changed", "sign_in_required", "session_locked"].includes(failure.code)
        )
          return;
        setError(message(failure));
      },
      Media.delay,
    );
    return () => {
      stopReporting();
      stopReceiving();
    };
  }, [api, identity?.sessionId, identity?.profileId]);
  useEffect(() => {
    closeTitles();
  }, [api, identity?.profileId, identity?.unlocked, closeTitles]);
  useEffect(() => {
    return () => videoQueue?.clear();
  }, [videoQueue]);
  useEffect(() => {
    if (videoQueue) void run(() => videoQueue.restore());
  }, [videoQueue, video?.playback.session_id, run]);
  const acceptIdentity = useCallback(
    async (restored: Identity, generation: number, client: Api) => {
      if (generation !== scope.current) return false;
      if (restored.unlocked) {
        const lease = `${restored.sessionId}:${++privacySequence.current}`;
        privateLeaseRef.current = lease;
        await Media.setProtectedScope(true, client.unlockRemainingMillis(), lease);
        if (generation !== scope.current) return false;
        setPrivateLease(lease);
      }
      privateUnlocked.current = restored.unlocked;
      activeProfile.current = restored.profileId;
      activeSession.current = restored.sessionId;
      setChoosingViewers(false);
      setIdentity(restored);
      return true;
    },
    [],
  );
  const refreshIdentity = useCallback(async () => {
    if (!api) return;
    const generation = scope.current;
    await acceptIdentity(await api.restore(), generation, api);
  }, [api, acceptIdentity]);
  useEffect(() => {
    if (!identity?.unlocked)
      void Media.setProtectedScope(false, 0, privateLease).catch(playbackError);
  }, [identity?.unlocked, privateLease, playbackError]);
  const saveSignIn = useCallback(
    async (
      client: Api,
      server: string,
      token: string,
      generation: number,
      beginSave: () => boolean,
    ) => {
      const prepared = await Media.prepareCredential(server, client.origin, token);
      const credential = parseDeviceCredential(prepared, server);
      const restored = await viewerRequired(() =>
        client.useDeviceSession(credential.access_token, credential.client_id),
      );
      if (generation !== scope.current || !beginSave()) return;
      connectionBusy.current = true;
      setConnecting(true);
      try {
        await Media.saveCredential(server, client.origin, token, restored?.profileName ?? "Shared");
        for (const other of storedCredentials(await Media.listCredentials(server, client.origin)))
          if (other.session_id !== credential.session_id)
            await Media.forgetCredential(server, other.session_id);
        if (restored) {
          if (!(await acceptIdentity(restored, generation, client))) return;
        } else if (generation === scope.current) setChoosingViewers(true);
        setChallenge(null);
      } finally {
        connectionBusy.current = false;
        setConnecting(false);
      }
    },
    [acceptIdentity],
  );
  useEffect(() => {
    if (!api || !challenge) return;
    const generation = scope.current;
    devicePairing.start(
      api,
      challenge,
      (authorization, beginSave) =>
        saveSignIn(api, authorization.serverId, authorization.token, generation, beginSave),
      () => generation === scope.current,
    );
    return () => devicePairing.clear();
  }, [api, challenge, devicePairing, saveSignIn]);
  useEffect(() => {
    if (
      !challenge ||
      !["denied", "expired", "failed", "cancelled"].includes(pairingState.phase) ||
      pairingState.error === null
    )
      return;
    setError(message(pairingState.error));
    setChallenge(null);
  }, [challenge, pairingState]);
  const hide = useCallback(async () => {
    const generation = ++scope.current;
    privateUnlocked.current = false;
    setPickedNzb(null);
    setHiding(true);
    playIntent.current++;
    const stopping = Media.setProtectedScope(false, 0, privateLease);
    setQuery("");
    setIdentity((value) => value && { ...value, unlocked: false, unlockedUntil: null });
    if (!api) {
      await stopping;
      setHiding(false);
      return;
    }
    try {
      await api.lockProtected();
    } finally {
      await stopping;
    }
    const restored = await api.restore();
    if (generation === scope.current) {
      activeProfile.current = restored.profileId;
      setIdentity(restored);
      setHiding(false);
    }
  }, [api, privateLease]);
  async function updateSession(work: (client: Api) => Promise<Identity>) {
    if (!api || !identity || connectionBusy.current) return;
    const expected = identity;
    connectionBusy.current = true;
    setUpdatingSession(true);
    try {
      await hide();
      if (
        api.identity?.sessionId !== expected.sessionId ||
        activeProfile.current !== expected.profileId
      )
        return;
      const generation = ++scope.current;
      playIntent.current++;
      clearBrowsing();
      await Media.stop();
      if (generation !== scope.current) return;
      const restored = await work(api);
      await acceptIdentity(restored, generation, api);
    } finally {
      connectionBusy.current = false;
      setUpdatingSession(false);
    }
  }
  useEffect(() => {
    if (!identity?.unlocked || !api) return;
    const timer = setTimeout(() => void run(hide), api.unlockRemainingMillis());
    return () => clearTimeout(timer);
  }, [identity, api, hide, run]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", () => {
      if (privateUnlocked.current && api)
        void run(async () => {
          if (await Media.playbackForeground()) return;
          await hide();
        });
    });
    return () => subscription.remove();
  }, [api, identity, hide, run]);
  async function chooseNzb() {
    if (!api || !identity) return;
    const profile = identity.profileId;
    const requiresUnlock = identity.unlocked;
    if (requiresUnlock) await hide();
    if (activeProfile.current !== profile) return;
    const generation = scope.current;
    const result = await Media.selectNzb();
    if (!result || generation !== scope.current || activeProfile.current !== profile) return;
    const file: unknown = JSON.parse(result);
    if (
      typeof file !== "object" ||
      file === null ||
      !("name" in file) ||
      !("nzb" in file) ||
      typeof file.name !== "string" ||
      typeof file.nzb !== "string"
    )
      throw new ApiError("invalid_nzb_document", 400);
    setPickedNzb({
      file: { name: file.name, nzb: file.nzb },
      profile,
      server: serverId,
      origin,
      requiresUnlock,
    });
  }
  function changeOrigin(value: string) {
    if (connectionBusy.current || challenge || browserSignIn) return;
    scope.current++;
    clearBrowsing();
    api?.forgetSession();
    setApi(null);
    setChallenge(null);
    setChoosingViewers(false);
    setInvitation(undefined);
    setOrigin(value);
  }
  async function scanServerCode() {
    if (connectionBusy.current || !serversLoaded || serverStoreFailed) return;
    const generation = scope.current;
    connectionBusy.current = true;
    setScanning(true);
    let candidate: ServerConnection | null = null;
    try {
      const value = await Media.scanServerCode();
      if (value !== null && generation === scope.current) candidate = serverConnectionFromQr(value);
    } catch (error) {
      if (generation === scope.current) throw error;
    } finally {
      connectionBusy.current = false;
      setScanning(false);
    }
    if (candidate !== null && generation === scope.current) {
      changeOrigin(candidate.origin);
      setInvitation(candidate.invitation);
    }
  }
  async function connect(target: string, expected?: string) {
    if (connectionBusy.current || signingOut) return;
    if (!serversLoaded || serverStoreFailed)
      throw new Error("Read or reset saved servers before connecting.");
    unreachableServer.current = null;
    connectionBusy.current = true;
    setConnecting(true);
    try {
      if (challenge || browserSignIn) await retirePendingPairing();
    } catch (error) {
      connectionBusy.current = false;
      setConnecting(false);
      throw error;
    }
    const generation = ++scope.current;
    privateUnlocked.current = false;
    activeProfile.current = null;
    activeSession.current = null;
    clearBrowsing();
    setChallenge(null);
    setChoosingViewers(false);
    api?.forgetSession();
    try {
      await Media.disconnect();
      const candidate = serverConnection(target);
      const proposed =
        candidate.invitation ?? (candidate.origin === origin ? invitation : undefined);
      const url = candidate.origin;
      const known = servers.find((server) => server.origin === url);
      const server = await checkServer(url, nativeTransport);
      if (generation !== scope.current) return;
      if (
        (known && known.server_id !== server.server_id) ||
        (proposed && proposed.serverId !== server.server_id)
      )
        throw new Error(
          "Server identity changed. Forget the saved server before connecting again.",
        );
      if (expected && expected !== server.server_id)
        throw new Error(
          "Server identity does not match the discovered server. Search again or enter its URL.",
        );
      if (!known && servers.length >= 64)
        throw new Error("Forget a saved server before adding another address.");
      await Media.rememberServer(server.server_id, url, server.name);
      await reloadServers();
      if (generation !== scope.current) return;
      setServerId(server.server_id);
      setOrigin(url);
      playIntent.current++;
      await Media.stop();
      setIdentity(null);
      const stored = proposed
        ? []
        : storedCredentials(await Media.listCredentials(server.server_id, url));
      const latest = stored[0];
      const saved = await Media.readCredential(server.server_id, url, latest?.session_id ?? null);
      if (generation !== scope.current) return;
      let connected = new Api(url, null, nativeTransport);
      setApi(connected);
      if (saved && latest) {
        try {
          const credential = parseDeviceCredential(saved, server.server_id);
          const restored = await connected.useDeviceSession(
            credential.access_token,
            credential.client_id,
          );
          if (await acceptIdentity(restored, generation, connected))
            await labelAccount(server.server_id, url, latest, restored);
          return;
        } catch (error) {
          if (error instanceof ApiError && error.code === "session_locked") {
            if (generation === scope.current) setChoosingViewers(true);
            return;
          }
          if (!(error instanceof ApiError) || error.status !== 401) throw error;
          connected.forgetSession();
          await Media.forgetCredential(server.server_id, latest.session_id);
          await Media.readCredential(server.server_id, url, null);
          connected = new Api(url, null, nativeTransport);
          setApi(connected);
          if (generation !== scope.current) return;
        }
      }
      if (!Platform.isTV && !proposed) {
        const controller = new AbortController();
        setInvitation(undefined);
        setBrowserSignIn(controller);
        void run(async () => {
          try {
            const token = await signInWithBrowser(
              connected,
              url,
              server.server_id,
              controller.signal,
            );
            if (generation === scope.current)
              await saveSignIn(connected, server.server_id, token, generation, () => true);
          } finally {
            if (generation === scope.current) setBrowserSignIn(null);
          }
        });
        return;
      }
      const validated = await requestPairing(connected, server.server_id, proposed);
      if (generation === scope.current) {
        setInvitation(undefined);
        setChallenge(validated);
      }
    } finally {
      connectionBusy.current = false;
      setConnecting(false);
    }
  }
  async function requestPairing(
    client: Api,
    server: string,
    proposed?: ServerConnection["invitation"],
  ) {
    const device = {
      client_id: deviceClient,
      device_name: Platform.isTV ? "Android TV" : "Android",
    };
    if (!proposed)
      return deviceChallenge(
        await client.oauth("/oauth/device_authorization", device),
        deviceClient,
        server,
      );
    const claimed = await claim_device_invitation(client, {
      clientId: deviceClient,
      deviceName: device.device_name,
      invitationCode: proposed.code,
      serverId: proposed.serverId,
    });
    return invitationChallenge(claimed, deviceClient, server);
  }
  async function labelAccount(
    server: string,
    url: string,
    account: StoredCredential,
    restored: Identity,
  ) {
    if (restored.profileName !== account.name)
      await Media.labelCredential(server, url, account.session_id, restored.profileName);
  }
  const returnToViewers = useCallback(async () => {
    const generation = ++scope.current;
    privateUnlocked.current = false;
    activeProfile.current = null;
    activeSession.current = null;
    clearBrowsing();
    playIntent.current++;
    setPartyOpen(false);
    const stopping = Promise.all([Media.stop(), Media.setProtectedScope(false, 0, privateLease)]);
    setIdentity(null);
    try {
      await api?.lockSession();
    } finally {
      await stopping;
      setHiding(false);
    }
    if (generation === scope.current) setChoosingViewers(true);
  }, [api, clearBrowsing, privateLease]);
  useDeviceEvent("foxytailHome", () => {
    setQuery("");
    selectTab("home");
  });
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
    if (!identity?.shared) return;
    idleTimer.current = setTimeout(
      () =>
        void run(async () => {
          const [video, music] = await Promise.all([
            Media.videoSnapshot().then(videoSnapshot),
            Media.musicPlaybackSnapshot().then(musicPlaybackSnapshot),
          ]);
          if ((video && video.playback.state !== "ended") || music?.playback.playing) restartIdle();
          else await returnToViewers();
        }),
      sharedIdleMillis,
    );
  }, [identity?.shared, returnToViewers, run]);
  useEffect(() => {
    restartIdle();
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [restartIdle]);
  useTVEventHandler(restartIdle);
  async function renameServer(server: SavedServer, name: string) {
    if (connectionBusy.current || signingOut) return;
    const updated = renameSavedServer(servers, server, name);
    const renamed = updated.find((entry) => entry.origin === server.origin)!;
    connectionBusy.current = true;
    setConnecting(true);
    try {
      await Media.renameServer(renamed.server_id, renamed.origin, renamed.name);
      await reloadServers();
    } finally {
      connectionBusy.current = false;
      setConnecting(false);
    }
  }
  async function retirePendingPairing() {
    const generation = ++scope.current;
    api?.forgetSession();
    browserSignIn?.abort();
    setBrowserSignIn(null);
    await devicePairing.cancel();
    if (generation !== scope.current) return;
    await Media.disconnect();
    if (generation !== scope.current) return;
    setChallenge(null);
  }
  async function cancelPairing() {
    if (connectionBusy.current) return;
    connectionBusy.current = true;
    setConnecting(true);
    try {
      await retirePendingPairing();
    } finally {
      connectionBusy.current = false;
      setConnecting(false);
    }
  }
  function confirmSignOut() {
    showDialog("Sign out?", undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void run(signOut) },
    ]);
  }
  function forgetServer(server: SavedServer) {
    showDialog(
      "Forget server?",
      `Remove saved addresses and credentials for ${server.name} from this device?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Forget server",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              if (connectionBusy.current) return;
              connectionBusy.current = true;
              setConnecting(true);
              try {
                if (server.server_id === serverId) {
                  if (challenge || browserSignIn) await retirePendingPairing();
                  scope.current++;
                  clearBrowsing();
                  setChallenge(null);
                  setChoosingViewers(false);
                  api?.forgetSession();
                  setApi(null);
                }
                await Media.forgetServer(server.server_id);
                await reloadServers();
              } finally {
                connectionBusy.current = false;
                setConnecting(false);
              }
            }),
        },
      ],
    );
  }
  function resetServers() {
    showDialog("Reset saved servers?", "Remove saved addresses and credentials from this device?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Reset saved servers",
        style: "destructive",
        onPress: () =>
          void run(async () => {
            if (connectionBusy.current) return;
            connectionBusy.current = true;
            setConnecting(true);
            try {
              if (challenge || browserSignIn) await retirePendingPairing();
              scope.current++;
              clearBrowsing();
              setChallenge(null);
              setChoosingViewers(false);
              api?.forgetSession();
              setApi(null);
              await Media.resetServers();
              await reloadServers();
            } finally {
              connectionBusy.current = false;
              setConnecting(false);
            }
          }),
      },
    ]);
  }
  async function playRemotely(target: RemoteReceiver, command: RemoteCommand) {
    if (!api) return;
    try {
      await control_playback(api, { id: target.id }, { command });
    } catch (error) {
      if (error instanceof ApiError && error.code === "receiver_unavailable") setRemoteTarget(null);
      throw error;
    }
    ToastAndroid.show(
      command.type === "stop" ? `Stopped on ${target.name}` : `Playing on ${target.name}`,
      ToastAndroid.SHORT,
    );
  }
  async function handleRemoteCommand(command: RemoteCommand) {
    switch (command.type) {
      case "movie":
        return playMovie(command.movieId, {
          editionId: command.editionId,
          fileId: command.fileId,
          expectedFingerprint: command.expectedFingerprint,
          resume: command.resume,
          startPosition: command.startPosition,
        });
      case "series":
        return playSeries(command.seriesId ?? undefined, remoteSeriesStart(command));
      case "item":
        if (api) await play(await get_item(api, { id: command.itemId }));
        return;
      case "music":
        openMusicQueue();
        return startMusic(command.items, command.position);
      case "book":
        openTab("books", { title: command.bookId });
        setRemoteReading((current) => ({
          book: command.bookId,
          request: (current?.request ?? 0) + 1,
        }));
        return;
      case "stop":
        return stopPlayback();
      default:
        return Media.controlPlayer(JSON.stringify(command));
    }
  }
  async function continueHere(receiver: RemoteReceiver) {
    if (!api) return;
    const { source, position } = await takeOverPlayback(api, receiver);
    setRemoteTarget(null);
    switch (source.type) {
      case "movie":
        return playMovie(
          source.movieId,
          {
            editionId: source.editionId,
            fileId: source.fileId,
            expectedFingerprint: source.expectedFingerprint,
            resume: false,
            startPosition: position,
          },
          null,
        );
      case "series":
        return playSeries(source.seriesId ?? undefined, remoteSeriesStart(source), position, null);
      case "item":
        return play(await get_item(api, { id: source.itemId }), position, null);
      case "music":
        return startMusic(source.items, source.position, true, null);
    }
  }
  async function startPlayback(start: (isCurrent: () => boolean) => Promise<void>) {
    const generation = scope.current;
    const intent = ++playIntent.current;
    const isCurrent = () => generation === scope.current && intent === playIntent.current;
    setStarting(intent);
    try {
      await Media.stop().catch(() => undefined);
      if (isCurrent()) await start(isCurrent);
    } catch (error) {
      if (isCurrent()) throw error;
    } finally {
      setStarting((current) => (current === intent ? null : current));
    }
  }
  function stopPlayback() {
    playIntent.current++;
    setStarting(null);
    return Media.stop();
  }
  async function startMusic(
    items?: string[],
    position = 0,
    resume = items === undefined,
    target = remoteTarget,
  ) {
    if (!api || !identity || !musicQueue) return;
    if (target) {
      if (items) return playRemotely(target, { type: "music", items, position });
      await musicQueue.restore();
      const { queue } = musicQueue.getSnapshot();
      return playRemotely(target, {
        type: "music",
        items: queue.items,
        position: queue.position,
      });
    }
    await startPlayback(async (isCurrent) => {
      await musicQueue.restore();
      if (items) await musicQueue.replace(items, position);
      if (!isCurrent()) return;
      await Media.startMusicQueue(
        origin,
        identity.profileId,
        identity.sessionId,
        identity.permissionsVersion,
        resume,
      );
    });
  }
  async function play(item: Item, startAt: number | null = null, target = remoteTarget) {
    if (target && item.kind !== "music")
      return playRemotely(target, { type: "item", itemId: item.id });
    if (item.kind === "music") {
      await startMusic([item.id], 0, startAt !== null, target);
      return;
    }
    if (!identity) return;
    await startPlayback(() =>
      Media.startVideo(
        origin,
        identity.profileId,
        identity.sessionId,
        identity.permissionsVersion,
        item.id,
        startAt,
      ),
    );
  }
  async function playSeries(
    series?: string,
    from?: VideoQueueStart,
    startAt: number | null = null,
    target = remoteTarget,
  ) {
    if (target)
      return playRemotely(target, {
        type: "series",
        seriesId: series ?? null,
        startEpisodeId: from?.startEpisodeId ?? null,
        order: from?.order ?? null,
        orderId: from?.orderId ?? null,
        shuffle: from?.shuffle ?? false,
      });
    if (!identity || !videoQueue) return;
    if (series) startedSeries.current = { seriesId: series, ...from };
    await startPlayback(async (isCurrent) => {
      try {
        await Media.startVideoQueue(
          origin,
          identity.profileId,
          identity.sessionId,
          identity.permissionsVersion,
          series ?? null,
          from?.startEpisodeId ?? null,
          from?.order ?? null,
          from?.orderId ?? null,
          from?.shuffle ?? false,
          startAt,
        );
      } finally {
        if (isCurrent()) await videoQueue.restore();
      }
    });
  }
  async function playMovie(
    movie: string,
    input: Omit<MoviePlaybackInput, "capabilities">,
    target = remoteTarget,
  ) {
    if (target)
      return playRemotely(target, {
        type: "movie",
        movieId: movie,
        editionId: input.editionId ?? null,
        fileId: input.fileId ?? null,
        expectedFingerprint: input.expectedFingerprint ?? null,
        resume: input.resume ?? true,
        startPosition: input.startPosition ?? null,
      });
    if (!identity) return;
    await startPlayback(() =>
      Media.startMovie(
        origin,
        identity.profileId,
        identity.sessionId,
        identity.permissionsVersion,
        movie,
        input.editionId ?? null,
        input.fileId ?? null,
        input.expectedFingerprint ?? null,
        input.resume ?? true,
        input.startPosition ?? null,
      ),
    );
  }
  function openTitle(target: TitleTarget) {
    setRemoteReading(null);
    visit(titleTabs[target.type], { title: target.id });
  }
  function playTitle(target: TitleTarget) {
    return target.type === "movie" ? playMovie(target.id, { resume: true }) : playSeries(target.id);
  }
  function openPerson(name: string) {
    visit(tab, { person: name });
  }
  function openNotification(notification: NotificationTarget) {
    if (notification.kind === "sign_in_ending") return openSettings("assistant");
    const target = notificationTitle(notification);
    if (target) openTitle(target);
    else selectTab("requests");
  }
  function openSettings(page: SettingsPage) {
    selectTab("settings");
    setSettingsPage(page);
  }
  function findBooks() {
    setDiscoverStart((current) => ({ kind: "books", request: (current?.request ?? 0) + 1 }));
    selectTab("discover");
  }
  function openFranchise(id: string, from?: TitleTarget) {
    visit(from?.type === "series" ? "series" : "movies", { franchises: true, franchise: id });
  }
  function openFranchises() {
    openTab(tab, { franchises: true, focusViewTabs: true });
  }
  function openMusicQueue() {
    openTab("music", { musicQueue: true });
  }
  function showLibrary() {
    openTab(tab, { focusViewTabs: true });
  }
  async function openSaved({ target }: CollectionChoice) {
    if (!api) return;
    if (target.type !== "item") {
      openTitle(target);
      return;
    }
    const generation = scope.current;
    const item = await get_item(api, { id: target.id });
    if (generation === scope.current) await play(item);
  }
  async function switchServer() {
    const generation = ++scope.current;
    const previous = api;
    const unlocked = identity?.unlocked;
    privateUnlocked.current = false;
    activeProfile.current = null;
    activeSession.current = null;
    clearBrowsing();
    playIntent.current++;
    const stopping = Promise.all([Media.stop(), Media.setProtectedScope(false, 0, privateLease)]);
    setIdentity(null);
    setApi(null);
    setChallenge(null);
    setChoosingViewers(false);
    try {
      if (previous && unlocked) await previous.lockProtected();
    } catch (error) {
      if (generation === scope.current) throw error;
    } finally {
      previous?.forgetSession();
      await stopping;
      if (generation === scope.current) await Media.disconnect();
      if (generation === scope.current) setHiding(false);
    }
  }
  async function signOut() {
    const session = identity?.sessionId;
    const generation = ++scope.current;
    setSigningOut(true);
    privateUnlocked.current = false;
    activeProfile.current = null;
    activeSession.current = null;
    clearBrowsing();
    playIntent.current++;
    const stopping = Promise.all([Media.stop(), Media.setProtectedScope(false, 0, privateLease)]);
    setIdentity(null);
    setChallenge(null);
    try {
      await api?.signOut();
    } finally {
      try {
        if (generation === scope.current && session)
          await Media.forgetCredential(serverId, session);
      } finally {
        try {
          await stopping;
        } finally {
          setHiding(false);
          setSigningOut(false);
        }
      }
    }
  }
  const scopedNzb =
    pickedNzb?.profile === identity?.profileId &&
    pickedNzb?.server === serverId &&
    pickedNzb?.origin === origin
      ? pickedNzb
      : null;
  const pendingNzbUnlock = !!(scopedNzb?.requiresUnlock && !identity?.unlocked);
  const launcherHeader = Platform.isTV && (
    <AppHeader>
      <LauncherActions connected={false} />
    </AppHeader>
  );
  if (distribution.appUpdates && updateRequired)
    return (
      <SafeAreaView style={styles.container}>
        {launcherHeader}
        <distribution.appUpdates.RequiredAppUpdate />
      </SafeAreaView>
    );
  if (resuming)
    return (
      <SafeAreaView style={styles.container}>
        {launcherHeader}
        <View style={{ flex: 1, justifyContent: "center" }}>
          <ActivityIndicator size="large" color={palette.accent} accessibilityLabel="Connecting" />
        </View>
      </SafeAreaView>
    );
  if (updatingSession)
    return (
      <SafeAreaView style={styles.container}>
        <Text accessibilityRole="progressbar" style={styles.title}>
          Updating session…
        </Text>
      </SafeAreaView>
    );
  if (signingOut)
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.title}>Signing out…</Text>
      </SafeAreaView>
    );
  if (hiding)
    return (
      <SafeAreaView style={styles.container}>
        {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
        <Button preferredFocus title="Retry hide" action={() => void run(hide)} />
        <Button title="Sign out" action={() => void run(signOut)} />
      </SafeAreaView>
    );
  const owner = identity && serverId ? offlineOwner(serverId, identity.accountId) : null;
  const returnTo = (index: number): ReturnTo | undefined => {
    const origin = trail[index - 1];
    if (!origin) return undefined;
    const label =
      origin.person ??
      origin.discovered?.item.title ??
      origin.tag?.keyword ??
      (origin.franchises ? "franchises" : tabLabel(origin.tab).toLowerCase());
    return { label: `Back to ${label}`, action: back };
  };
  const offlineValue = {
    library: offlineLibrary,
    owner,
    api: identity ? api : null,
    run,
    open: () => visit("offline", {}),
  };
  const covering = (place: Place, index: number, viewer: Identity) => {
    const back = returnTo(index);
    if (!back) return null;
    if (place.person)
      return (
        <Person
          api={api!}
          name={place.person}
          child={viewer.child}
          run={run}
          returnTo={back}
          openTitle={openTitle}
        />
      );
    if (place.discovered) {
      const { discovered } = place;
      return (
        <DiscoverTitlePage
          api={api!}
          identity={viewer}
          target={discovered}
          run={run}
          returnTo={back}
          openPerson={openPerson}
          openTag={(keyword) => visit("discover", { tag: { kind: discovered.kind, keyword } })}
          openShelf={() => selectTab(discovered.kind === "books" ? "books" : "music")}
        />
      );
    }
    if (place.tag)
      return (
        <Discover
          initial={place.tag}
          api={api!}
          identity={viewer}
          active={place === current}
          run={run}
          returnTo={back}
        />
      );
    return null;
  };
  const storedDownloads = offlineSnapshot.entries.some((entry) => entry.owner === storedOwner);
  const accountActions: AccountAction[] = [
    { label: "Credits", icon: "info", action: () => setCreditsOpen(true) },
    { label: "Switch server", icon: "server", action: () => void run(switchServer) },
  ];
  if (!identity?.shared)
    accountActions.push({ label: "Sign out", icon: "signOut", action: confirmSignOut });
  return (
    <OfflineProvider value={offlineValue}>
      <SafeAreaView
        onTouchStart={restartIdle}
        style={[
          styles.container,
          !Platform.isTV &&
            width < 600 && {
              paddingHorizontal: 16,
              paddingTop: 12,
              paddingBottom: identity && layout === "bar" ? 8 : 16,
            },
        ]}
      >
        {appearance && <AppearanceDialog close={() => setAppearance(false)} />}
        {ambient && (
          <DeviceSettingsProvider value={deviceSettings}>
            <AmbientDialog run={run} close={() => setAmbient(false)} />
          </DeviceSettingsProvider>
        )}
        {starting !== null && (
          <ThemedModal
            title="Player"
            heading={null}
            size="full"
            close={() => void run(stopPlayback)}
          >
            <View style={{ flex: 1, justifyContent: "center" }}>
              <ActivityIndicator
                size="large"
                color={palette.accent}
                accessibilityLabel="Starting playback"
              />
            </View>
          </ThemedModal>
        )}
        {creditsOpen && identity && api && (
          <Credits api={api} close={() => setCreditsOpen(false)} />
        )}
        {partyOpen && identity && api && (
          <ThemedModal title="Watch party" steady="compact" close={() => setPartyOpen(false)}>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12 }}>
              <ViewerChoices
                api={api}
                initial={identity.party}
                submitLabel="Save"
                allowEmpty
                onChosen={async (updated) => {
                  const generation = ++scope.current;
                  clearBrowsing();
                  setPartyOpen(false);
                  await acceptIdentity(updated, generation, api);
                }}
              />
            </ScrollView>
          </ThemedModal>
        )}
        {error !== "" && (!challenge || pairingState.error === null) && (
          <ErrorNotice message={error} dismiss={() => setError("")} />
        )}
        <View style={{ flex: 1, minHeight: 0, flexDirection: "column-reverse" }}>
          <View style={{ flex: 1, minHeight: 0 }}>
            {!identity && offlineMode && storedOwner ? (
              <Offline
                library={offlineLibrary}
                owner={storedOwner}
                api={null}
                run={run}
                connect={() => setOfflineMode(false)}
                editableSettings
              />
            ) : !identity && choosingViewers && api && !challenge && !browserSignIn ? (
              <WhoIsWatching
                api={api}
                onChosen={async (chosen) => {
                  await acceptIdentity(chosen, scope.current, api);
                }}
              />
            ) : !identity ? (
              <Connection
                origin={origin}
                changeOrigin={changeOrigin}
                challenge={challenge}
                browserSignIn={browserSignIn !== null}
                pairing={pairingState}
                retryPairing={() => void devicePairing.retry()}
                cancelPairing={() => void run(cancelPairing)}
                servers={servers}
                loaded={serversLoaded && offlineSnapshot.loaded}
                failed={serverStoreFailed}
                busy={
                  connecting || scanning || ["saving", "cancelling"].includes(pairingState.phase)
                }
                canScan={canScan}
                scan={() => void run(scanServerCode)}
                run={run}
                connect={(url, expected) => void run(() => connect(url, expected))}
                forget={forgetServer}
                rename={renameServer}
                reset={resetServers}
                reload={() => void run(reloadServers)}
                offline={storedDownloads ? () => setOfflineMode(true) : undefined}
              />
            ) : (
              <View
                style={{
                  flex: 1,
                  minHeight: 0,
                  flexDirection: navigationSide[layout],
                  gap: layout === "bar" ? 8 : themeMetrics(theme).gap,
                }}
              >
                <View
                  key={identity.party.join()}
                  style={{ flex: 1, minWidth: 0, minHeight: 0 }}
                  onLayout={measureContent}
                >
                  <LoadFailures value={loadFailures}>
                    <DiscoverProvider
                      api={api!}
                      identity={identity}
                      run={run}
                      openDiscovered={(target) => visit("discover", { discovered: target })}
                      openTitle={openTitle}
                      playTitle={playTitle}
                      openRequests={() => selectTab("requests")}
                    >
                      {discoverKept && !identity.child && (
                        <WarmScreen active={discovering} returned={current.returned}>
                          <Discover
                            key={`${identity.profileId}:${identity.unlocked}:${discoverStart?.request ?? 0}`}
                            initial={{ kind: discoverStart?.kind ?? "movie" }}
                            api={api!}
                            identity={identity}
                            active={discovering}
                            run={run}
                          />
                        </WarmScreen>
                      )}
                      {trail.map((place, index) =>
                        coversTab(place) ? (
                          <KeptScreen key={place.id} active={place === current}>
                            {covering(place, index, identity)}
                          </KeptScreen>
                        ) : (
                          place.tab !== "discover" && (
                            <KeptScreen key={place.id} active={place === current}>
                              {place.tab === "home" && (
                                <Home
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  identity={identity}
                                  query={query}
                                  onQuery={setQuery}
                                  run={run}
                                  play={play}
                                  playSeries={playSeries}
                                  open={openTitle}
                                  openFranchise={openFranchise}
                                  openPerson={openPerson}
                                  show={(tab, collection = null) => openTab(tab, { collection })}
                                  ask={
                                    assistant
                                      ? (question) => {
                                          setAskQuestion(question);
                                          selectTab("ask");
                                        }
                                      : undefined
                                  }
                                />
                              )}
                              {place.tab === "requests" && !identity.child && (
                                <Requests
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  identity={identity}
                                  run={run}
                                  play={play}
                                  openTitle={openTitle}
                                  discover={() => selectTab("discover")}
                                />
                              )}
                              {place.tab === "upcoming" && !identity.child && (
                                <ComingUp
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  run={run}
                                  discover={() => selectTab("discover")}
                                />
                              )}
                              {place.tab === "downloads" && identity.admin && (
                                <Downloads
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  run={run}
                                  configure={() => openSettings("downloader")}
                                  selection={{
                                    file: pendingNzbUnlock ? null : (scopedNzb?.file ?? null),
                                    pendingUnlock: pendingNzbUnlock,
                                    choose: chooseNzb,
                                    unlocked: identity.unlocked,
                                    clear: (file) =>
                                      setPickedNzb((current) =>
                                        current?.file === file ? null : current,
                                      ),
                                  }}
                                />
                              )}
                              {place.tab === "movies" && !place.franchises && (
                                <Movies
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  library={libraries!.movies}
                                  admin={identity.admin}
                                  run={run}
                                  play={playMovie}
                                  initialMovie={place.title}
                                  returnTo={returnTo(index)}
                                  openPerson={openPerson}
                                  openFranchise={openFranchise}
                                  openFranchises={openFranchises}
                                  focusViewTabs={place.focusViewTabs}
                                  manageLibraries={() => openSettings("libraries")}
                                  browsingMemory={browsingMemory}
                                />
                              )}
                              {place.tab === "series" && !place.franchises && (
                                <Television
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  library={libraries!.series}
                                  admin={identity.admin}
                                  child={identity.child}
                                  run={run}
                                  play={play}
                                  queue={videoQueue!}
                                  playNext={playSeries}
                                  initialSeries={place.title}
                                  returnTo={returnTo(index)}
                                  openPerson={openPerson}
                                  openFranchise={openFranchise}
                                  openFranchises={openFranchises}
                                  focusViewTabs={place.focusViewTabs}
                                  manageLibraries={() => openSettings("libraries")}
                                  browsingMemory={browsingMemory}
                                />
                              )}
                              {place.tab === "youtube" &&
                                !identity.child &&
                                distribution.youtube && (
                                  <distribution.youtube.YouTube
                                    key={`${identity.profileId}:${identity.unlocked}`}
                                    api={api!}
                                    identity={identity}
                                    run={run}
                                    openSettings={() => openSettings("youtube")}
                                  />
                                )}
                              {place.tab === "ask" && (
                                <AskAi
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  identity={identity}
                                  run={run}
                                  openTitle={openTitle}
                                  playMovie={(id) => playMovie(id, { resume: true })}
                                  playSeries={(id) => playSeries(id)}
                                  playMusic={startMusic}
                                  question={askQuestion}
                                  questionAsked={() => setAskQuestion(null)}
                                  voice={voice}
                                />
                              )}
                              {(place.tab === "movies" || place.tab === "series") &&
                                place.franchises && (
                                  <Franchises
                                    key={`${identity.profileId}:${identity.unlocked}`}
                                    api={api!}
                                    identity={identity}
                                    run={run}
                                    media={place.tab}
                                    showLibrary={showLibrary}
                                    focusViewTabs={place.focusViewTabs}
                                    selected={place.franchise}
                                    select={chooseFranchise}
                                    returnTo={returnTo(index)}
                                  />
                                )}
                              {place.tab === "music" && (
                                <Music
                                  admin={identity.admin}
                                  key={identity.profileId}
                                  api={api!}
                                  run={run}
                                  play={startMusic}
                                  queue={musicQueue!}
                                  startOnQueue={place.musicQueue}
                                  initialRelease={place.title}
                                  returnTo={returnTo(index)}
                                />
                              )}
                              {place.tab === "books" && (
                                <Books
                                  key={`${identity.profileId}:${identity.unlocked}:${remoteReading?.request ?? 0}`}
                                  api={api!}
                                  run={run}
                                  initialBook={place.title}
                                  openReader={remoteReading?.book === place.title}
                                  readRemotely={
                                    remoteTarget
                                      ? (book) =>
                                          playRemotely(remoteTarget, {
                                            type: "book",
                                            bookId: book,
                                          })
                                      : null
                                  }
                                  returnTo={returnTo(index)}
                                  browsingMemory={browsingMemory}
                                  admin={identity.admin}
                                  findBooks={identity.child ? null : findBooks}
                                  manageLibraries={() => openSettings("libraries")}
                                />
                              )}
                              {place.tab === "offline" && owner && (
                                <DeviceSettingsProvider value={deviceSettings}>
                                  <Offline
                                    library={offlineLibrary}
                                    owner={owner}
                                    api={api}
                                    run={run}
                                    editableSettings={identity.deviceSettings === "open"}
                                  />
                                </DeviceSettingsProvider>
                              )}
                              {place.tab === "collections" && (
                                <Collections
                                  key={`${identity.profileId}:${identity.unlocked}`}
                                  api={api!}
                                  opened={place.collection}
                                  run={run}
                                  open={openSaved}
                                />
                              )}
                              {place.tab === "settings" &&
                                identity.deviceSettings !== "unavailable" && (
                                  <DeviceSettingsProvider value={deviceSettings}>
                                    <Settings
                                      key={`${identity.sessionId}:${identity.profileId}:${identity.permissionsVersion}:${settingsPage}`}
                                      api={api!}
                                      identity={identity}
                                      run={run}
                                      initialPage={settingsPage}
                                      approve={async (secret) => {
                                        const generation = scope.current;
                                        await acceptIdentity(
                                          await api!.approveSettings(secret),
                                          generation,
                                          api!,
                                        );
                                      }}
                                      expire={refreshIdentity}
                                      updateAccount={(changes) =>
                                        updateSession((client) => client.updateAccount(changes))
                                      }
                                    />
                                  </DeviceSettingsProvider>
                                )}
                            </KeptScreen>
                          )
                        ),
                      )}
                    </DiscoverProvider>
                  </LoadFailures>
                  <NowPlaying api={api!} video={video} run={run} openMusic={openMusicQueue} />
                </View>
                <Navigation
                  layout={layout}
                  tab={tab}
                  focusSelected={!current.returned}
                  admin={identity.admin}
                  child={identity.child}
                  settings={identity.deviceSettings !== "unavailable"}
                  assistant={assistant}
                  select={selectTab}
                  account={accountActions}
                />
              </View>
            )}
          </View>
          <AppHeader>
            {distribution.appUpdates && <distribution.appUpdates.AppUpdateButton />}
            {identity ? (
              <>
                {identity.adult && identity.ageLimit == null && (
                  <ProtectedToggle
                    unlocked={identity.unlocked}
                    hide={() => void run(hide)}
                    unlock={async (pin) => {
                      const generation = scope.current;
                      await unlock_protected_content(api!, { pin });
                      const restored = await api!.restore();
                      await acceptIdentity(restored, generation, api!);
                    }}
                  />
                )}
                {!Platform.isTV && (
                  <RemotePlaybackButton
                    api={api!}
                    target={remoteTarget}
                    choose={setRemoteTarget}
                    continueHere={(receiver) => void run(() => continueHere(receiver))}
                  />
                )}
                <NotificationsButton
                  key={`notifications:${identity.sessionId}:${identity.profileId}`}
                  api={api!}
                  identity={identity}
                  server={{ id: serverId, origin }}
                  run={run}
                  open={openNotification}
                />
                {!Platform.isTV && identity.admin && (
                  <Uploads
                    key={`uploads:${identity.sessionId}:${identity.profileId}`}
                    api={api!}
                    identity={identity}
                    run={run}
                    approve={async (secret) => {
                      const generation = scope.current;
                      await acceptIdentity(await api!.approveSettings(secret), generation, api!);
                    }}
                  />
                )}
                {(identity.shared || !identity.child) && (
                  <IconButton
                    icon="users"
                    label={identity.shared ? "Who’s watching" : "Watch party"}
                    active={identity.party.length > 0}
                    count={identity.party.length}
                    action={() =>
                      identity.shared ? void run(returnToViewers) : setPartyOpen(true)
                    }
                  />
                )}
                {layout !== "bar" &&
                  accountActions.map((entry) => <IconButton key={entry.label} {...entry} />)}
              </>
            ) : (
              <IconButton icon="palette" label="Appearance" action={() => setAppearance(true)} />
            )}
            {Platform.isTV && (!identity || identity.shared) && (
              <IconButton icon="lightbulb" label="Ambient light" action={() => setAmbient(true)} />
            )}
            {!identity?.child && !(identity && layout === "sidebar") && (
              <LauncherActions connected={identity !== null} />
            )}
          </AppHeader>
        </View>
      </SafeAreaView>
    </OfflineProvider>
  );
}
function useAppStyles() {
  const { theme } = useTheme();
  return useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          paddingHorizontal: Platform.isTV ? 20 : themeMetrics(theme).padding,
          paddingTop: Platform.isTV ? 12 : themeMetrics(theme).padding,
          paddingBottom: Platform.isTV ? 0 : themeMetrics(theme).padding,
        },
        heading: { color: theme.colors.accent, fontSize: 30, marginBottom: 20 },
        form: { gap: 16 },
        input: {
          color: theme.colors.text,
          backgroundColor: theme.colors.raised,
          padding: 12,
          borderRadius: themeMetrics(theme).radius,
          minWidth: 200,
          marginVertical: 8,
        },
        code: { color: theme.colors.text, fontSize: 42, letterSpacing: 8 },
        row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
        title: { color: theme.colors.text, fontSize: 22 },
      }),
    [theme],
  );
}
