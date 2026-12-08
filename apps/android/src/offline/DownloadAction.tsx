import { useState } from "react";
import { offlineStatus, offlineStatusLabel, planFeatures } from "@foxytail/features";
import { Button } from "../controls";
import { openPlan, useLocked } from "../plan/usePlan";
import { useOffline, useOfflineSnapshot, type OfflineValue } from "./OfflineContext";

type Props = { items: string[]; title: string; fileId?: string; label?: string; compact?: boolean };

export function DownloadAction(props: Props) {
  const offline = useOffline();
  if (!offline?.owner || !offline.api || !props.items.length) return null;
  return <Download offline={offline} {...props} />;
}

function Download({
  offline,
  items,
  title,
  fileId,
  label = "Download",
  compact = false,
}: Props & { offline: OfflineValue }) {
  const snapshot = useOfflineSnapshot(offline.library);
  const locked = useLocked(offline.api, planFeatures.offlineDownloads);
  const [starting, setStarting] = useState(false);
  const owner = offline.owner!;
  const { status, fraction, missing } = offlineStatus(
    snapshot.entries.filter((entry) => entry.owner === owner),
    items,
  );
  const upgrade = locked && status === "none";
  const text = upgrade ? "Upgrade" : offlineStatusLabel(status, fraction, label);
  return (
    <Button
      title={compact ? undefined : text}
      icon={status === "ready" ? "check" : status === "paused" ? "pause" : "download"}
      label={`${text}: ${title}`}
      busy={starting}
      selected={status === "ready"}
      action={() => {
        if (upgrade) {
          openPlan();
          return;
        }
        if (status !== "none") {
          offline.open();
          return;
        }
        setStarting(true);
        void offline
          .run(() => offline.library.add(offline.api!, owner, missing, fileId))
          .finally(() => setStarting(false));
      }}
    />
  );
}
