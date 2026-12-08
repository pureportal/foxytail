import { useState } from "react";
import { offlineStatus, offlineStatusLabel, planFeatures } from "@foxytail/features";
import { openPlan, useLocked } from "../plan/usePlan";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import { useOffline, useOfflineSnapshot, type OfflineValue } from "./OfflineContext";
import "./offline.css";

type Props = {
  items: string[];
  title: string;
  fileId?: string;
  label?: string;
  compact?: boolean;
};

export function DownloadButton(props: Props) {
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
  const percent = Math.round(fraction * 100);
  const start = () => {
    setStarting(true);
    void offline
      .run(() => offline.library.add(offline.api!, owner, missing, fileId))
      .finally(() => setStarting(false));
  };
  const icon = starting ? (
    <Spinner />
  ) : status === "ready" ? (
    <Icon name="downloaded" />
  ) : status === "active" ? (
    <svg className="download-ring" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="8" />
      <circle cx="10" cy="10" r="8" pathLength="100" strokeDasharray={`${percent} 100`} />
    </svg>
  ) : status === "failed" ? (
    <Icon name="warning" />
  ) : status === "paused" ? (
    <Icon name="pause" />
  ) : (
    <Icon name="offline" />
  );
  return (
    <button
      type="button"
      className={compact ? "icon-button download-button" : "button-with-icon download-button"}
      data-status={status}
      aria-label={compact ? `${text}: ${title}` : undefined}
      title={compact ? text : undefined}
      disabled={starting}
      onClick={upgrade ? openPlan : status === "none" ? start : offline.open}
    >
      {icon}
      {!compact && text}
    </button>
  );
}
