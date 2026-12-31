import { useCallback, useEffect, useRef, useState } from "react";
import {
  get_storage_balance,
  preview_storage_balance,
  start_storage_balance,
  stop_storage_balance,
  update_library,
  update_storage_balance,
  type Api,
} from "@foxytail/sdk";
import type { BalancePlan, BalanceSettings, StorageBalance } from "@foxytail/contracts";
import { balanceRunning, balanceableLibraries, message, planFeatures } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { StorageDisks } from "./StorageDisks";
import { StorageBalancing } from "./StorageBalancing";
import { UpgradeButton } from "../plan/UpgradeButton";
import { preparePlan, useLocked } from "../plan/usePlan";
import { StorageMoves } from "./StorageMoves";
import { StorageStatus } from "./StorageStatus";
import { PageSpinner } from "../Spinner";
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
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pollError, setPollError] = useState("");
  const [savedRevision, setSavedRevision] = useState<number | null>(null);
  const load = useCallback(async () => {
    setBalance(await get_storage_balance(api));
  }, [api]);
  const loadPlan = useCallback(async () => {
    setPlan(await preview_storage_balance(api));
  }, [api]);
  useEffect(() => {
    void run(async () => {
      try {
        await Promise.all([load(), loadPlan(), preparePlan(api)]);
      } finally {
        setReady(true);
      }
    });
  }, [api, run, load, loadPlan]);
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
      const saved = await update_storage_balance(api, settings);
      setSavedRevision(saved.revision);
      await Promise.all([load(), loadPlan()]);
    });
  const toggleLibrary = (library: string, balanced: boolean) =>
    void act(async () => {
      await update_library(api, { id: library }, { balanced });
      await Promise.all([load(), loadPlan(), refreshLibraries()]);
    });
  if (!balance || !ready) return <PageSpinner label="Loading storage settings" />;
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
                  await stop_storage_balance(api);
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
                  await start_storage_balance(api);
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
