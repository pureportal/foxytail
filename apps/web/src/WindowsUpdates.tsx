import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { version } from "../package.json";
import { invoke } from "./native";
import { Spinner } from "./Spinner";
import { WindowTitlebar } from "./WindowTitlebar";
import { WindowsUpdateController, type UpdatePhase } from "./windows-update-controller";

export const CHECK_WINDOWS_UPDATES = "foxytail:check-app-updates";

const progress: Partial<Record<UpdatePhase, string>> = {
  checking: "Checking for updates…",
  downloading: "Downloading update…",
  installing: "Installing update…",
};

function RequiredUpdate({ children }: { children: ReactNode }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const required = dialog.current!;
    required.showModal();
    return () => required.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="required-update"
      aria-labelledby={title}
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.preventDefault();
      }}
    >
      <WindowTitlebar title="Foxytail" />
      <div className="loading-page">
        <h1 id={title}>Update Foxytail</h1>
        {children}
      </div>
    </dialog>
  );
}

export function WindowsUpdates({
  origin,
  playback,
  watching,
  stopPlayback,
  mayLeave,
}: {
  origin: string;
  playback: boolean;
  watching: boolean;
  stopPlayback: () => void;
  mayLeave: () => Promise<boolean>;
}) {
  const [controller] = useState(
    () =>
      new WindowsUpdateController(version, {
        check: () => invoke<string | null>("check_windows_update", { origin }),
        download: () => invoke<void>("download_windows_update", { origin }),
        install: () => invoke<void>("install_windows_update", { origin }),
      }),
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const playing = useRef(playback);
  playing.current = playback;
  const [manual, setManual] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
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
  const label = progress[state.phase];
  async function install() {
    if ((await mayLeave()) && !playing.current) await controller.install();
  }
  if (state.required && !watching)
    return (
      <RequiredUpdate>
        {label ? (
          <Spinner label={label} large />
        ) : state.phase === "error" ? (
          <>
            <p role="alert">{state.error}</p>
            <button className="primary" onClick={() => void controller.check(true)}>
              Try again
            </button>
          </>
        ) : playback ? (
          <button className="primary" onClick={stopPlayback}>
            Stop playback
          </button>
        ) : (
          <button className="primary" onClick={() => void install()}>
            Restart to update
          </button>
        )}
      </RequiredUpdate>
    );
  if (!manual && (state.phase !== "ready" || dismissed === state.version)) return null;
  return (
    <section className="app-update" aria-label="App update">
      {manual && available === false && (
        <p>Install the latest Foxytail release to enable app updates.</p>
      )}
      {manual && label && <p role="status">{label}</p>}
      {manual && state.phase === "current" && <p role="status">Up to date</p>}
      {state.phase === "ready" && (
        <button
          disabled={playback}
          onClick={() => {
            setManual(true);
            void install();
          }}
        >
          {playback ? "Stop playback to update" : `Restart to update to ${state.version}`}
        </button>
      )}
      {manual && (state.error || initializationError) && (
        <p role="alert">{state.error || initializationError}</p>
      )}
      {!label && (
        <button
          onClick={() => {
            setManual(false);
            setDismissed(state.version);
          }}
        >
          Dismiss
        </button>
      )}
    </section>
  );
}
