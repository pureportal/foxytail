import { useState } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import type { FranchiseDetail } from "@foxytail/contracts";
import { message, saveFranchiseAutoRequest } from "@foxytail/features";
import { ActionRow, Button, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

const checked = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function FranchiseAutoRequest({
  api,
  detail,
  run,
  saved,
}: {
  api: Api;
  detail: FranchiseDetail;
  run: (work: () => Promise<void>) => Promise<void>;
  saved: () => void;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = detail.auto_request;
  const save = (enabled: boolean) =>
    void run(async () => {
      setBusy(true);
      try {
        await saveFranchiseAutoRequest(api, detail.franchise.id, enabled);
        setOpen(false);
        saved();
      } finally {
        setBusy(false);
      }
    });
  return (
    <>
      <Button
        icon="download"
        label={status.enabled ? "Auto download is on" : "Auto download"}
        selected={status.enabled}
        action={() => setOpen(true)}
      />
      {open && (
        <ThemedModal title={`Auto download ${detail.franchise.name}`} close={() => setOpen(false)}>
          <Text style={styles.text}>
            Every missing title is requested and downloaded, including new ones added to the
            franchise later.
          </Text>
          {status.last_run_at && (
            <Text style={styles.muted}>
              {status.requested} requested so far · Last checked{" "}
              {checked.format(new Date(status.last_run_at))}
            </Text>
          )}
          {status.last_error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {message(new ApiError(status.last_error, 400))}
            </Text>
          )}
          <ActionRow>
            <Button
              primary={!status.enabled}
              destructive={status.enabled}
              preferredFocus
              title={status.enabled ? "Turn off" : "Turn on"}
              busy={busy}
              action={() => save(!status.enabled)}
            />
          </ActionRow>
        </ThemedModal>
      )}
    </>
  );
}
