import { useState } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import type { FranchiseDetail } from "@foxytail/contracts";
import { message, saveFranchiseAutoRequest } from "@foxytail/features";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import "../auto-request.css";

const checked = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function FranchiseAutoRequest({
  api,
  detail,
  run,
  onSaved,
}: {
  api: Api;
  detail: FranchiseDetail;
  run: (work: () => Promise<void>) => Promise<void>;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = detail.autoRequest;
  const label = status.enabled ? "Auto download is on" : "Auto download";
  const save = (enabled: boolean) =>
    void run(async () => {
      setBusy(true);
      try {
        await saveFranchiseAutoRequest(api, detail.franchise.id, enabled);
        setOpen(false);
        onSaved();
      } finally {
        setBusy(false);
      }
    });
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-pressed={status.enabled}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <Icon name="cloudDownload" />
      </button>
      {open && (
        <Modal title={`Auto download ${detail.franchise.name}`} onClose={() => setOpen(false)}>
          <div className="auto-request-form">
            <p>
              Every missing title is requested and downloaded, including new ones added to the
              franchise later.
            </p>
            {status.lastRunAt && (
              <p className="auto-request-status">
                {status.requested} requested so far · Last checked{" "}
                {checked.format(new Date(status.lastRunAt))}
              </p>
            )}
            {status.lastError && (
              <p className="form-error" role="alert">
                {message(new ApiError(status.lastError, 400))}
              </p>
            )}
            <div className="auto-request-actions">
              <button
                type="button"
                className={status.enabled ? undefined : "primary"}
                disabled={busy}
                onClick={() => save(!status.enabled)}
              >
                {status.enabled ? "Turn off" : "Turn on"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
