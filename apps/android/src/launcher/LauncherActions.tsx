import { useState } from "react";
import { Platform } from "react-native";
import { IconButton } from "../controls";
import { AppsDialog } from "./AppsDialog";
import { openSystemSettings, useLauncher } from "./launcherStore";

export function LauncherActions({ connected }: { connected: boolean }) {
  const { home } = useLauncher();
  const [browsing, setBrowsing] = useState(false);
  if (!Platform.isTV || (!home && !connected)) return null;
  return (
    <>
      <IconButton icon="more" label="All apps" action={() => setBrowsing(true)} />
      {home && <IconButton icon="system" label="TV settings" action={openSystemSettings} />}
      {browsing && <AppsDialog close={() => setBrowsing(false)} />}
    </>
  );
}
