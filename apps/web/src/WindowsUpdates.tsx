import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import { invoke } from "./native";
import { WindowsUpdateController } from "./windows-update-controller";

export const CHECK_WINDOWS_UPDATES = "foxytail:check-app-updates";

export function WindowsUpdates({
  api,
  playback,
  mayLeave,
}: {
  api: Api;
  playback: boolean;
  mayLeave: () => Promise<boolean>;
}) {
  const [controller] = useState(
    () =>
      new WindowsUpdateController({
        check: async () =>
          invoke<string | null>("check_windows_update", {
            origin: api.origin,
            authorization: await api.authorization(),
          }),
        download: async () =>
          invoke<void>("download_windows_update", {
            origin: api.origin,
            authorization: await api.authorization(),
          }),
        install: () => invoke<void>("install_windows_update", { origin: api.origin }),
      }),
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const playing = useRef(playback);
  playing.current = playback;
  const [manual, setManual] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [initializationError, setInitializationError] = useState("");
  useEffect(() => {
    let mounted = true;
    let enabled = false;
    const check = (manual = false) => {
      if (enabled && document.visibilityState === "visible") void controller.check(manual);
    };
    const requested = () => {
      setManual(true);
      check(true);
    };
    const resumed = () => check();
    window.addEventListener(CHECK_WINDOWS_UPDATES, requested);
    document.addEventListener("visibilitychange", resumed);
    const timer = setInterval(resumed, 60_000);
    void invoke<boolean>("windows_updates_available").then(
      (value) => {
        if (!mounted) return;
        enabled = value;
        setAvailable(value);
        check();
      },
      () => {
        if (mounted)
          setInitializationError("Could not initialize updates. Restart Foxytail and try again.");
      },
    );
    return () => {
      mounted = false;
      controller.dispose();
      clearInterval(timer);
      window.removeEventListener(CHECK_WINDOWS_UPDATES, requested);
      document.removeEventListener("visibilitychange", resumed);
    };
  }, [controller]);
  if (!manual && state.phase !== "ready") return null;
  return (
    <section className="app-update" aria-label="App update">
      {manual && available === false && (
        <p>Install the latest Foxytail release to enable app updates.</p>
      )}
      {manual && state.phase === "checking" && <p role="status">Checking for updates…</p>}
      {manual && state.phase === "downloading" && <p role="status">Downloading update…</p>}
      {manual && state.phase === "current" && <p role="status">Up to date</p>}
      {state.phase === "ready" && (
        <button
          disabled={playback}
          onClick={() => {
            setManual(true);
            void (async () => {
              if ((await mayLeave()) && !playing.current) await controller.install();
            })();
          }}
        >
          {playback ? "Stop playback to update" : `Restart to update to ${state.version}`}
        </button>
      )}
      {state.phase === "installing" && <p role="status">Installing update…</p>}
      {manual && (state.error || initializationError) && (
        <p role="alert">{state.error || initializationError}</p>
      )}
      {manual && !["checking", "downloading", "installing"].includes(state.phase) && (
        <button onClick={() => setManual(false)}>Dismiss</button>
      )}
    </section>
  );
}
