import { AppearanceDialog } from "./AppearanceDialog";
import { useWindowDimensions } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useCallback, useEffect, useState, useRef, useMemo, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Platform,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Api,
  ApiError,
  checkServer,
  savedServers,
  renameSavedServer,
  serverConnection,
  serverConnectionFromQr,
  pairingChallenge,
  parseDeviceCredential,
  type SavedServer,
  type ServerConnection,
  serverCapabilities,
} from "@foxytail/sdk";
import type {
  Identity,
  Item,
  PairingChallenge,
  CollectionChoice,
  MoviePlaybackInput,
} from "@foxytail/contracts";
import Media from "./specs/NativeMedia";
import { nativeTransport } from "./transport";
import { Button, IconButton } from "./controls";
import { Requests } from "./Requests";
import { Downloads } from "./Downloads";
import type { NzbFile } from "./NzbUpload";
import { Music } from "./Music";
import { Television } from "./Television";
import { Collections } from "./Collections";
import { Franchises } from "./Franchises";
import { AskAi } from "./AskAi";
import { YouTube } from "./youtube/YouTube";
import { Movies } from "./Movies";
import { Home } from "./Home";
import { Books } from "./Books";
import { Discover } from "./Discover";
import {
  MusicQueue,
  VideoQueue,
  DevicePairing,
  OfflineLibrary,
  message,
  offlineOwner,
  type TitleTarget,
  type VideoQueueStart,
} from "@foxytail/features";
import { Offline } from "./Offline";
import { nativeCapabilities, nativeOfflineStore } from "./offline/nativeStore";
import { OfflineProvider } from "./offline/OfflineContext";
import { useVideoPlayback } from "./useVideoPlayback";
import { NowPlaying } from "./NowPlaying";
import { Connection } from "./Connection";
import { Credits } from "./Credits";
import { AppHeader, Navigation, tabLabel, useNavigationLayout, type NativeTab } from "./Navigation";
import { ProtectedToggle } from "./ProtectedToggle";
import { Settings } from "./Settings";
import { AppUpdates } from "./AppUpdates";
import { AccountPicker, storedAccounts, type StoredAccount } from "./AccountPicker";

const startupAttempts = 4;
const startupRetryMillis = 1500;

export function App() {
  const [appearance, setAppearance] = useState(false);
  const { width } = useWindowDimensions();
  const styles = useAppStyles();
  const { theme } = useTheme();
  const layout = useNavigationLayout();
  const scope = useRef(0);
  const [origin, setOrigin] = useState("");
  const [invitation, setInvitation] = useState<ServerConnection["invitation"]>(undefined);
  const [serverId, setServerId] = useState("");
  const [servers, setServers] = useState<SavedServer[]>([]);
  const [serversLoaded, setServersLoaded] = useState(false);
  const [serverStoreFailed, setServerStoreFailed] = useState(false);
  const serverRead = useRef(0);
  const connectionBusy = useRef(false);
  const [connecting, setConnecting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [updatingSession, setUpdatingSession] = useState(false);
  const [api, setApi] = useState<Api | null>(null);
  const [challenge, setChallenge] = useState<PairingChallenge | null>(null);
  const [accounts, setAccounts] = useState<StoredAccount[] | null>(null);
  const pairingTemporary = useRef(false);
  const devicePairing = useMemo(() => new DevicePairing(), []);
  const pairingState = useSyncExternalStore(devicePairing.subscribe, devicePairing.getSnapshot);
  const [identity, setIdentity] = useState<Identity | null>(null);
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
  const [tab, setTab] = useState<NativeTab>("home");
  const [assistant, setAssistant] = useState(false);
  useEffect(() => {
    setAssistant(false);
    if (!api || !identity) return;
    let active = true;
    serverCapabilities(api).then(
      (capabilities) => active && setAssistant(capabilities.assistant),
      () => active && setAssistant(false),
    );
    return () => {
      active = false;
    };
  }, [api, identity?.session_id, identity?.profile_id]);
  const [returnTab, setReturnTab] = useState<NativeTab | null>(null);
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
  const [seriesTarget, setSeriesTarget] = useState<string | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<string | null>(null);
  const [movieTarget, setMovieTarget] = useState<string | null>(null);
  const [bookTarget, setBookTarget] = useState<string | null>(null);
  const [franchiseTarget, setFranchiseTarget] = useState<string | null>(null);
  const [queueRequest, setQueueRequest] = useState(0);
  const selectTab = useCallback((value: NativeTab) => {
    setReturnTab(null);
    setSeriesTarget(null);
    setReleaseTarget(null);
    setMovieTarget(null);
    setBookTarget(null);
    setFranchiseTarget(null);
    setTab(value);
  }, []);
  const leaveTab = useRef<(() => boolean) | null>(null);
  useEffect(() => {
    leaveTab.current =
      identity && tab !== "home"
        ? () => {
            selectTab("home");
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
    setQuery("");
    setTab("home");
    setReturnTab(null);
    setSeriesTarget(null);
    setReleaseTarget(null);
    setMovieTarget(null);
    setBookTarget(null);
  }, []);
  const musicClient = useMemo(
    () => (api && identity ? api.sessionClient() : null),
    [api, identity?.session_id, identity?.profile_id, identity?.permissions_version],
  );
  const musicQueue = useMemo(
    () => (musicClient ? new MusicQueue(musicClient) : null),
    [musicClient],
  );
  useEffect(() => () => musicClient?.forgetSession(), [musicClient]);
  const videoQueue = useMemo(
    () => (api && identity ? new VideoQueue(api) : null),
    [api, identity?.profile_id, identity?.unlocked],
  );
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
    }
  }, []);
  useEffect(() => {
    if (!identity || !serverId) return;
    const owner = offlineOwner(serverId, identity.account_id);
    setStoredOwner(owner);
    void Media.setOfflineOwner(owner).catch((failure) => setError(message(failure)));
  }, [identity?.account_id, serverId]);
  useEffect(() => {
    if (!identity || !api || !serverId) return;
    return offlineLibrary.keepInSync(
      api,
      offlineOwner(serverId, identity.account_id),
      (failure) => {
        if (failure instanceof ApiError && failure.status !== 401) setError(message(failure));
      },
    );
  }, [offlineLibrary, api, identity?.account_id, serverId]);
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
      if (!last) return;
      const stored = storedAccounts(await Media.listCredentials(last.server_id, last.origin));
      if (!stored.length) return;
      for (let attempt = 1; ; attempt++) {
        try {
          await connect(last.origin, last.server_id);
          return;
        } catch (error) {
          if (!(error instanceof TypeError) || attempt === startupAttempts) throw error;
          await new Promise<void>((resolve) => setTimeout(resolve, attempt * startupRetryMillis));
        }
      }
    }).finally(() => setResuming(false));
  }, [servers, serversLoaded, serverStoreFailed, run]);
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
  }, [api, identity?.session_id]);
  useEffect(() => {
    setPickedNzb(null);
  }, [api, identity?.profile_id]);
  useEffect(() => {
    setSeriesTarget(null);
    setReleaseTarget(null);
    setMovieTarget(null);
    setBookTarget(null);
  }, [api, identity?.profile_id, identity?.unlocked]);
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
        const lease = `${restored.session_id}:${++privacySequence.current}`;
        privateLeaseRef.current = lease;
        await Media.setProtectedScope(true, client.unlockRemainingMillis(), lease);
        if (generation !== scope.current) return false;
        setPrivateLease(lease);
      }
      privateUnlocked.current = restored.unlocked;
      activeProfile.current = restored.profile_id;
      activeSession.current = restored.session_id;
      setAccounts(null);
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
  useEffect(() => {
    if (!api || !challenge) return;
    const generation = scope.current;
    devicePairing.start(
      api,
      challenge,
      async (authorization, beginSave) => {
        const prepared = await Media.prepareCredential(
          authorization.serverId,
          api.origin,
          authorization.token,
        );
        const credential = parseDeviceCredential(prepared, authorization.serverId);
        const restored = await api.useDeviceSession(credential.access_token);
        if (generation !== scope.current || !beginSave()) return;
        connectionBusy.current = true;
        setConnecting(true);
        try {
          if (!pairingTemporary.current)
            await Media.saveCredential(
              authorization.serverId,
              api.origin,
              authorization.token,
              restored.profile_name,
            );
          if (!(await acceptIdentity(restored, generation, api))) return;
          setChallenge(null);
        } finally {
          connectionBusy.current = false;
          setConnecting(false);
        }
      },
      () => generation === scope.current,
    );
    return () => devicePairing.clear();
  }, [api, challenge, devicePairing, acceptIdentity]);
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
    setIdentity((value) => value && { ...value, unlocked: false, unlocked_until: null });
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
      activeProfile.current = restored.profile_id;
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
        api.identity?.session_id !== expected.session_id ||
        activeProfile.current !== expected.profile_id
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
    const profile = identity.profile_id;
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
    if (connectionBusy.current || challenge) return;
    scope.current++;
    clearBrowsing();
    api?.forgetSession();
    setApi(null);
    setChallenge(null);
    setAccounts(null);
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
    connectionBusy.current = true;
    setConnecting(true);
    try {
      if (challenge) await retirePendingPairing();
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
    setAccounts(null);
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
        : storedAccounts(await Media.listCredentials(server.server_id, url));
      const latest = stored[0];
      const saved = await Media.readCredential(server.server_id, url, latest?.session_id ?? null);
      if (generation !== scope.current) return;
      let connected = new Api(url, null, nativeTransport);
      setApi(connected);
      if (saved && latest) {
        try {
          const restored = await connected.useDeviceSession(
            parseDeviceCredential(saved, server.server_id).access_token,
          );
          if (await acceptIdentity(restored, generation, connected))
            await labelAccount(server.server_id, url, latest, restored);
          return;
        } catch (error) {
          if (
            !(error instanceof ApiError) ||
            !(error.status === 401 || error.code === "session_locked")
          )
            throw error;
          connected.forgetSession();
          if (error.status === 401)
            await Media.forgetCredential(server.server_id, latest.session_id);
          await Media.readCredential(server.server_id, url, null);
          connected = new Api(url, null, nativeTransport);
          setApi(connected);
          const remaining = storedAccounts(await Media.listCredentials(server.server_id, url));
          if (generation !== scope.current) return;
          if (remaining.length) {
            setAccounts(remaining);
            return;
          }
        }
      }
      const validated = await requestPairing(connected, server.server_id, false, proposed);
      if (generation === scope.current) {
        pairingTemporary.current = false;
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
    temporary: boolean,
    proposed?: ServerConnection["invitation"],
  ) {
    const nextChallenge = await client.request<PairingChallenge>(
      proposed ? "/api/v1/auth/device/invitations/claim" : "/api/v1/auth/device/start",
      "POST",
      {
        device_name: Platform.isTV ? "Android TV" : "Android",
        ...(temporary ? { temporary: true } : {}),
        ...(proposed ? { invitation_code: proposed.code, server_id: proposed.serverId } : {}),
      },
    );
    return pairingChallenge(nextChallenge, server);
  }
  async function labelAccount(
    server: string,
    url: string,
    account: StoredAccount,
    restored: Identity,
  ) {
    if (restored.profile_name !== account.name)
      await Media.labelCredential(server, url, account.session_id, restored.profile_name);
  }
  async function addAccount(temporary: boolean) {
    if (connectionBusy.current) return;
    const generation = ++scope.current;
    connectionBusy.current = true;
    setConnecting(true);
    try {
      await Media.readCredential(serverId, origin, null);
      const connected = new Api(origin, null, nativeTransport);
      setApi(connected);
      const validated = await requestPairing(connected, serverId, temporary);
      if (generation === scope.current) {
        pairingTemporary.current = temporary;
        setChallenge(validated);
      }
    } finally {
      connectionBusy.current = false;
      setConnecting(false);
    }
  }
  async function openAccount(account: StoredAccount, pin?: string) {
    if (connectionBusy.current) return true;
    const generation = ++scope.current;
    connectionBusy.current = true;
    setConnecting(true);
    try {
      const saved = await Media.readCredential(serverId, origin, account.session_id);
      if (generation !== scope.current) return true;
      const connected = new Api(origin, null, nativeTransport);
      setApi(connected);
      if (!saved) {
        setAccounts(storedAccounts(await Media.listCredentials(serverId, origin)));
        return true;
      }
      let restored: Identity;
      try {
        restored = await connected.resumeDeviceSession(
          parseDeviceCredential(saved, serverId).access_token,
          pin,
        );
      } catch (error) {
        if (error instanceof ApiError && error.code === "pin_required") return false;
        if (error instanceof ApiError && error.status === 401) {
          await Media.forgetCredential(serverId, account.session_id);
          await Media.readCredential(serverId, origin, null);
          const remaining = storedAccounts(await Media.listCredentials(serverId, origin));
          if (generation === scope.current) setAccounts(remaining);
        }
        throw error;
      }
      if (await acceptIdentity(restored, generation, connected))
        await labelAccount(serverId, origin, account, restored);
      return true;
    } finally {
      connectionBusy.current = false;
      setConnecting(false);
    }
  }
  async function showAccounts(generation: number, includeEmpty: boolean) {
    await Media.readCredential(serverId, origin, null);
    const remaining = storedAccounts(await Media.listCredentials(serverId, origin));
    if (generation !== scope.current || (!includeEmpty && !remaining.length)) return;
    setApi(new Api(origin, null, nativeTransport));
    setAccounts(remaining);
  }
  async function switchAccount() {
    const generation = ++scope.current;
    const previous = api;
    privateUnlocked.current = false;
    activeProfile.current = null;
    activeSession.current = null;
    clearBrowsing();
    playIntent.current++;
    const stopping = Promise.all([Media.stop(), Media.setProtectedScope(false, 0, privateLease)]);
    setIdentity(null);
    try {
      await previous?.lockSession();
    } finally {
      previous?.forgetSession();
      await stopping;
      setHiding(false);
    }
    if (generation === scope.current) await showAccounts(generation, true);
  }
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
  function forgetServer(server: SavedServer) {
    Alert.alert(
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
                  if (challenge) await retirePendingPairing();
                  scope.current++;
                  clearBrowsing();
                  setChallenge(null);
                  setAccounts(null);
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
    Alert.alert(
      "Reset saved servers?",
      "Remove saved addresses and credentials from this device?",
      [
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
                if (challenge) await retirePendingPairing();
                scope.current++;
                clearBrowsing();
                setChallenge(null);
                setAccounts(null);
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
      ],
    );
  }
  async function startMusic(items?: string[], position = 0) {
    if (!api || !identity || !musicQueue) return;
    const generation = scope.current;
    const intent = ++playIntent.current;
    await Media.stop();
    if (generation !== scope.current || intent !== playIntent.current) return;
    await musicQueue.restore();
    if (items) await musicQueue.replace(items, position);
    if (generation !== scope.current || intent !== playIntent.current) return;
    await Media.startMusicQueue(
      origin,
      identity.profile_id,
      identity.session_id,
      identity.permissions_version,
      items === undefined,
    );
  }
  async function play(item: Item) {
    if (item.kind === "music") {
      await startMusic([item.id]);
      return;
    }
    if (!identity) return;
    const generation = scope.current;
    const intent = ++playIntent.current;
    await Media.stop();
    if (generation !== scope.current || intent !== playIntent.current) return;
    await Media.startVideo(
      origin,
      identity.profile_id,
      identity.session_id,
      identity.permissions_version,
      item.id,
    );
  }
  async function playSeries(series?: string, from?: VideoQueueStart) {
    if (!identity || !videoQueue) return;
    const generation = scope.current;
    const intent = ++playIntent.current;
    await Media.stop();
    if (generation !== scope.current || intent !== playIntent.current) return;
    try {
      await Media.startVideoQueue(
        origin,
        identity.profile_id,
        identity.session_id,
        identity.permissions_version,
        series ?? null,
        from?.start_episode_id ?? null,
        from?.order ?? null,
        from?.order_id ?? null,
      );
    } finally {
      if (generation === scope.current && intent === playIntent.current) await videoQueue.restore();
    }
  }
  async function playMovie(movie: string, input: Omit<MoviePlaybackInput, "capabilities">) {
    if (!identity) return;
    const generation = scope.current;
    const intent = ++playIntent.current;
    await Media.stop();
    if (generation !== scope.current || intent !== playIntent.current) return;
    await Media.startMovie(
      origin,
      identity.profile_id,
      identity.session_id,
      identity.permissions_version,
      movie,
      input.edition_id ?? null,
      input.file_id ?? null,
      input.expected_fingerprint ?? null,
      input.resume ?? true,
      input.start_at ?? null,
    );
  }
  function openTitle(target: TitleTarget) {
    setReturnTab(tab);
    if (target.type === "series") {
      setSeriesTarget(target.id);
      setTab("series");
    } else if (target.type === "movie") {
      setMovieTarget(target.id);
      setTab("movies");
    } else if (target.type === "book") {
      setBookTarget(target.id);
      setTab("books");
    } else {
      setReleaseTarget(target.id);
      setTab("music");
    }
  }
  function openFranchise(id: string, from: TitleTarget) {
    setReturnTab(tab);
    if (from.type === "movie") setMovieTarget(from.id);
    if (from.type === "series") setSeriesTarget(from.id);
    setFranchiseTarget(id);
    setTab("franchises");
  }
  async function openSaved({ target }: CollectionChoice) {
    if (!api) return;
    if (target.type !== "item") {
      openTitle(target);
      return;
    }
    const generation = scope.current;
    const item = await api.request<Item>(`/api/v1/items/${encodeURIComponent(target.id)}`);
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
    setAccounts(null);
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
    const session = identity?.session_id;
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
    if (generation === scope.current) await showAccounts(generation, false);
  }
  const scopedNzb =
    pickedNzb?.profile === identity?.profile_id &&
    pickedNzb?.server === serverId &&
    pickedNzb?.origin === origin
      ? pickedNzb
      : null;
  const pendingNzbUnlock = !!(scopedNzb?.requiresUnlock && !identity?.unlocked);
  if (resuming)
    return (
      <SafeAreaView style={[styles.container, { justifyContent: "center" }]}>
        <ActivityIndicator size="large" accessibilityLabel="Connecting" />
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
        {error !== "" && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        <Button title="Retry hide" action={() => void run(hide)} />
        <Button title="Sign out" action={() => void run(signOut)} />
      </SafeAreaView>
    );
  const owner = identity && serverId ? offlineOwner(serverId, identity.account_id) : null;
  const returnTo = returnTab
    ? {
        label: `Back to ${tabLabel(returnTab).toLowerCase()}`,
        action: () => {
          const targets = { movie: movieTarget, series: seriesTarget, franchise: franchiseTarget };
          selectTab(returnTab);
          if (returnTab === "movies") setMovieTarget(targets.movie);
          if (returnTab === "series") setSeriesTarget(targets.series);
          if (returnTab === "franchises") setFranchiseTarget(targets.franchise);
        },
      }
    : undefined;
  const offlineValue = {
    library: offlineLibrary,
    owner,
    api: identity ? api : null,
    run,
    open: () => setTab("offline"),
  };
  const storedDownloads = offlineSnapshot.entries.some((entry) => entry.owner === storedOwner);
  return (
    <OfflineProvider value={offlineValue}>
      <SafeAreaView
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
        <AppUpdates connected={api !== null && identity !== null} />
        {appearance && <AppearanceDialog close={() => setAppearance(false)} />}
        <AppHeader>
          {identity ? (
            <>
              {identity.adult && (
                <ProtectedToggle
                  unlocked={identity.unlocked}
                  hide={() => void run(hide)}
                  unlock={async (pin) => {
                    const generation = scope.current;
                    await api!.request("/api/v1/protected/unlock", "POST", { pin });
                    const restored = await api!.restore();
                    await acceptIdentity(restored, generation, api!);
                  }}
                />
              )}
              <Credits key={`${identity.profile_id}:${identity.unlocked}`} api={api!} run={run} />
              <IconButton
                icon="users"
                label="Switch account"
                action={() => void run(switchAccount)}
              />
              <IconButton
                icon="server"
                label="Switch server"
                action={() => void run(switchServer)}
              />
              <IconButton icon="signOut" label="Sign out" action={() => void run(signOut)} />
            </>
          ) : (
            <IconButton icon="palette" label="Appearance" action={() => setAppearance(true)} />
          )}
        </AppHeader>
        {error !== "" && (!challenge || pairingState.error === null) && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        {!identity && offlineMode && storedOwner ? (
          <Offline
            library={offlineLibrary}
            owner={storedOwner}
            api={null}
            run={run}
            connect={() => setOfflineMode(false)}
          />
        ) : !identity && accounts && !challenge ? (
          <AccountPicker
            accounts={accounts}
            busy={connecting}
            open={openAccount}
            add={() => void run(() => addAccount(false))}
            signInOnce={() => void run(() => addAccount(true))}
            switchServer={() => void run(switchServer)}
            run={run}
          />
        ) : !identity ? (
          <Connection
            origin={origin}
            changeOrigin={changeOrigin}
            challenge={challenge}
            pairing={pairingState}
            retryPairing={() => void devicePairing.retry()}
            cancelPairing={() => void run(cancelPairing)}
            servers={servers}
            loaded={serversLoaded}
            failed={serverStoreFailed}
            busy={connecting || scanning || ["saving", "cancelling"].includes(pairingState.phase)}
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
              flexDirection: layout === "sidebar" ? "row" : "column",
              gap: layout === "bar" ? 8 : themeMetrics(theme).gap,
            }}
          >
            {layout !== "bar" && (
              <Navigation
                layout={layout}
                tab={tab}
                admin={identity.admin}
                child={identity.child}
                assistant={assistant}
                select={selectTab}
              />
            )}
            <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
              {tab === "home" && (
                <Home
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  identity={identity}
                  query={query}
                  onQuery={setQuery}
                  run={run}
                  play={play}
                  playSeries={playSeries}
                  open={openTitle}
                  show={selectTab}
                />
              )}
              {tab === "discover" && !identity.child && (
                <Discover
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  identity={identity}
                  run={run}
                  openRequests={() => selectTab("requests")}
                  openLibrary={selectTab}
                />
              )}
              {tab === "requests" && !identity.child && (
                <Requests
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  identity={identity}
                  run={run}
                  play={play}
                  openTitle={openTitle}
                />
              )}
              {tab === "downloads" && identity.admin && (
                <Downloads
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  run={run}
                  selection={{
                    file: pendingNzbUnlock ? null : (scopedNzb?.file ?? null),
                    pendingUnlock: pendingNzbUnlock,
                    choose: chooseNzb,
                    unlocked: identity.unlocked,
                    clear: (file) =>
                      setPickedNzb((current) => (current?.file === file ? null : current)),
                  }}
                />
              )}
              {tab === "movies" && (
                <Movies
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  admin={identity.admin}
                  run={run}
                  play={playMovie}
                  initialMovie={movieTarget}
                  returnTo={returnTo}
                  openFranchise={openFranchise}
                />
              )}
              {tab === "series" && (
                <Television
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  admin={identity.admin}
                  run={run}
                  play={play}
                  queue={videoQueue!}
                  playNext={playSeries}
                  initialSeries={seriesTarget}
                  returnTo={returnTo}
                  openFranchise={openFranchise}
                />
              )}
              {tab === "youtube" && !identity.child && (
                <YouTube
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  identity={identity}
                  run={run}
                />
              )}
              {tab === "ask" && (
                <AskAi
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  identity={identity}
                  run={run}
                  openTitle={openTitle}
                  playMovie={(id) => playMovie(id, { resume: true })}
                  playSeries={(id) => playSeries(id)}
                  playMusic={startMusic}
                  openRequests={() => selectTab("requests")}
                />
              )}
              {tab === "franchises" && (
                <Franchises
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  identity={identity}
                  run={run}
                  selected={franchiseTarget}
                  select={setFranchiseTarget}
                  returnTo={returnTab === "franchises" ? undefined : returnTo}
                  openTitle={openTitle}
                  playMovie={(id) => playMovie(id, { resume: true })}
                  playSeries={(id) => playSeries(id)}
                  openRequests={() => selectTab("requests")}
                />
              )}
              {tab === "music" && (
                <Music
                  admin={identity.admin}
                  key={identity.profile_id}
                  api={api!}
                  run={run}
                  play={startMusic}
                  queue={musicQueue!}
                  showQueue={queueRequest}
                  initialRelease={releaseTarget}
                  returnTo={returnTo}
                />
              )}
              {tab === "books" && (
                <Books
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  run={run}
                  initialBook={bookTarget}
                  returnTo={returnTo}
                />
              )}
              {tab === "offline" && owner && (
                <Offline library={offlineLibrary} owner={owner} api={api} run={run} />
              )}
              {tab === "collections" && (
                <Collections
                  key={`${identity.profile_id}:${identity.unlocked}`}
                  api={api!}
                  run={run}
                  open={openSaved}
                />
              )}
              {tab === "settings" && (
                <Settings
                  key={`${identity.session_id}:${identity.profile_id}:${identity.permissions_version}`}
                  api={api!}
                  identity={identity}
                  run={run}
                  approve={async (secret) => {
                    const generation = scope.current;
                    await acceptIdentity(await api!.approveSettings(secret), generation, api!);
                  }}
                  expire={refreshIdentity}
                  updateAccount={(changes) =>
                    updateSession((client) => client.updateAccount(changes))
                  }
                  savePin={(pin, password) =>
                    updateSession(async (client) => {
                      await client.request("/api/v1/protected/pin", "PUT", { pin, password });
                      return client.restore();
                    })
                  }
                />
              )}
              <NowPlaying
                api={api!}
                video={video}
                run={run}
                openMusic={() => {
                  selectTab("music");
                  setQueueRequest((value) => value + 1);
                }}
              />
            </View>
            {layout === "bar" && (
              <Navigation
                layout={layout}
                tab={tab}
                admin={identity.admin}
                child={identity.child}
                assistant={assistant}
                select={selectTab}
              />
            )}
          </View>
        )}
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
          backgroundColor: theme.colors.background,
          backgroundImage: `radial-gradient(circle at 8% 0%, ${theme.colors.accent}17, ${theme.colors.accent}00 55%)`,
          paddingHorizontal: Platform.isTV ? 20 : themeMetrics(theme).padding,
          paddingVertical: Platform.isTV ? 12 : themeMetrics(theme).padding,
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
        error: { color: theme.colors.danger, padding: 10 },
      }),
    [theme],
  );
}
