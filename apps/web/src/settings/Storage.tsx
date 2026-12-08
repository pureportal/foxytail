import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { BalancePlan, BalanceSettings, StorageBalance } from "@foxytail/contracts";
import { balanceRunning, balanceableLibraries, message, planFeatures } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { StorageDisks } from "./StorageDisks";
import { StorageBalancing } from "./StorageBalancing";
import { UpgradeButton } from "../plan/UpgradeButton";
import { useLocked } from "../plan/usePlan";
import { StorageMoves } from "./StorageMoves";
import { StorageStatus } from "./StorageStatus";
import "./storage.css";

export function StorageSettings({
  api,
  run,
  refreshLibraries,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  refreshLibraries: () => Promise<void>;
}) {
  const [balance, setBalance] = useState<StorageBalance | null>(null);
  const locked = useLocked(api, planFeatures.storageBalancing);
  const [plan, setPlan] = useState<BalancePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [pollError, setPollError] = useState("");
  const [savedRevision, setSavedRevision] = useState<number | null>(null);
  const load = useCallback(async () => {
    setBalance(await api.request<StorageBalance>("/api/v1/storage-balance"));
  }, [api]);
  const loadPlan = useCallback(async () => {
    setPlan(await api.request<BalancePlan>("/api/v1/storage-balance/plan"));
  }, [api]);
  useEffect(() => {
    void run(async () => {
      await Promise.all([load(), loadPlan()]);
    });
  }, [run, load, loadPlan]);
  const running = balance !== null && balanceRunning(balance);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (!running) {
      if (wasRunning.current) void run(loadPlan);
      wasRunning.current = false;
      return;
    }
    wasRunning.current = true;
    const timer = window.setInterval(() => {
      load().then(
        () => setPollError(""),
        (error) => setPollError(message(error)),
      );
    }, 2000);
    return () => window.clearInterval(timer);
  }, [running, load, loadPlan, run]);
  const act = (work: () => Promise<void>) => {
    setBusy(true);
    return run(async () => {
      try {
        await work();
      } finally {
        setBusy(false);
      }
    });
  };
  const save = (settings: BalanceSettings) =>
    act(async () => {
      const saved = await api.request<BalanceSettings>("/api/v1/storage-balance", "PUT", settings);
      setSavedRevision(saved.revision);
      await Promise.all([load(), loadPlan()]);
    });
  const toggleLibrary = (library: string, balanced: boolean) =>
    void act(async () => {
      await api.request(`/api/v1/libraries/${encodeURIComponent(library)}`, "PATCH", {
        balanced,
      });
      await Promise.all([load(), loadPlan(), refreshLibraries()]);
    });
  if (!balance) return <section className="settings-section" aria-busy="true" />;
  const libraries = balanceableLibraries(balance);
  return (
    <>
      <section className="settings-section">
        <h2>Disks</h2>
        <StorageDisks disks={balance.disks} />
      </section>
      <section className="settings-section storage-balancing">
        <div className="section-heading">
          <h2>Balancing</h2>
          {running ? (
            <button
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await api.request("/api/v1/storage-balance/stop", "POST");
                  await load();
                })
              }
            >
              Stop
            </button>
          ) : locked ? (
            <UpgradeButton className="primary" />
          ) : (
            <button
              className="primary"
              disabled={busy || !libraries.length || plan?.count === 0}
              onClick={() =>
                void act(async () => {
                  await api.request("/api/v1/storage-balance/run", "POST");
                  await load();
                })
              }
            >
              Run now
            </button>
          )}
        </div>
        <StorageStatus balance={balance} running={running} />
        {pollError && <ErrorNotice message={pollError} />}
        {!locked && (
          <>
            <StorageBalancing
              key={balance.settings.revision}
              settings={balance.settings}
              busy={busy}
              confirmed={savedRevision === balance.settings.revision}
              onSave={save}
            />
            <fieldset className="storage-libraries">
              <legend>Libraries</legend>
              {libraries.length ? (
                libraries.map((library) => (
                  <label key={library.id} className="library-toggle">
                    <input
                      type="checkbox"
                      checked={library.balanced}
                      disabled={busy}
                      onChange={(event) => toggleLibrary(library.id, event.target.checked)}
                    />
                    {library.name}
                  </label>
                ))
              ) : (
                <p className="muted">Add a folder on another disk to a library to balance it.</p>
              )}
            </fieldset>
          </>
        )}
      </section>
      <section className="settings-section">
        <h2>Moves</h2>
        <StorageMoves plan={plan} moves={balance.moves} />
      </section>
    </>
  );
}
