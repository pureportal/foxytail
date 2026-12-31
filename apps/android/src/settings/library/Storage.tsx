import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  update_library,
  get_storage_balance,
  preview_storage_balance,
  start_storage_balance,
  stop_storage_balance,
  update_storage_balance,
  type Api,
} from "@foxytail/sdk";
import type { BalancePlan, BalanceSettings, StorageBalance } from "@foxytail/contracts";
import { balanceRunning, balanceableLibraries, message, planFeatures } from "@foxytail/features";
import { Button, Check, listEndPadding, Loading, useStyles } from "../../controls";
import { UpgradeButton } from "../../plan/UpgradeButton";
import { preparePlan, useLocked } from "../../plan/usePlan";
import { ErrorNotice } from "../../Notices";
import { Text } from "../../ThemedText";
import { StorageBalancing } from "./StorageBalancing";
import { StorageDisks } from "./StorageDisks";
import { StorageMoves } from "./StorageMoves";
import { StorageStatus } from "./StorageStatus";
import type { Run } from "./actions";

export function StorageSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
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
    const timer = setInterval(() => {
      load().then(
        () => setPollError(""),
        (error) => setPollError(message(error)),
      );
    }, 2000);
    return () => clearInterval(timer);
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
      await Promise.all([load(), loadPlan()]);
    });
  if (!balance || !ready) return <Loading />;
  const libraries = balanceableLibraries(balance);
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text accessibilityRole="header" style={styles.section}>
        Disks
      </Text>
      <StorageDisks disks={balance.disks} />
      <View style={[styles.row, { justifyContent: "space-between", gap: 8 }]}>
        <Text accessibilityRole="header" style={styles.section}>
          Balancing
        </Text>
        {running ? (
          <Button
            title="Stop"
            disabled={busy}
            action={() =>
              void act(async () => {
                await stop_storage_balance(api);
                await load();
              })
            }
          />
        ) : locked ? (
          <UpgradeButton />
        ) : (
          <Button
            title="Run now"
            primary
            disabled={busy || !libraries.length || plan?.count === 0}
            action={() =>
              void act(async () => {
                await start_storage_balance(api);
                await load();
              })
            }
          />
        )}
      </View>
      <StorageStatus balance={balance} running={running} />
      {pollError !== "" && <ErrorNotice message={pollError} dismiss={() => setPollError("")} />}
      {!locked && (
        <>
          <StorageBalancing
            key={balance.settings.revision}
            settings={balance.settings}
            busy={busy}
            confirmed={savedRevision === balance.settings.revision}
            save={save}
          />
          <Text style={styles.label}>Libraries</Text>
          {libraries.length ? (
            libraries.map((library) => (
              <Check
                key={library.id}
                label={library.name}
                value={library.balanced}
                disabled={busy}
                change={(balanced) => toggleLibrary(library.id, balanced)}
              />
            ))
          ) : (
            <Text style={styles.muted}>
              Add a folder on another disk to a library to balance it.
            </Text>
          )}
        </>
      )}
      <Text accessibilityRole="header" style={styles.section}>
        Moves
      </Text>
      <StorageMoves plan={plan} moves={balance.moves} />
    </ScrollView>
  );
}
