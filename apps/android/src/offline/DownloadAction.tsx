import { useState } from "react";
import { offlineStatus, offlineStatusLabel } from "@foxytail/features";
import { Button } from "../controls";
import { useOffline, useOfflineSnapshot, type OfflineValue } from "./OfflineContext";

type Props = { items: string[]; title: string; fileId?: string; label?: string };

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
}: Props & { offline: OfflineValue }) {
  const snapshot = useOfflineSnapshot(offline.library);
  const [starting, setStarting] = useState(false);
  const owner = offline.owner!;
  const { status, fraction, missing } = offlineStatus(
    snapshot.entries.filter((entry) => entry.owner === owner),
    items,
  );
  const text = offlineStatusLabel(status, fraction, label);
  return (
    <Button
      title={text}
      label={`${text}: ${title}`}
      busy={starting}
      selected={status === "ready"}
      action={() => {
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
