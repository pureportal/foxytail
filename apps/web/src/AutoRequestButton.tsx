import { useState } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import {
  autoRequestTops,
  message,
  saveAutoRequest,
  type AutoRequestRule,
  type AutoRequestTarget,
} from "@foxytail/features";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

const checked = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function AutoRequestButton({
  api,
  target,
  label,
  rule,
  run,
  onSaved,
}: {
  api: Api;
  target: AutoRequestTarget;
  label: string;
  rule: AutoRequestRule | null;
  run: (work: () => Promise<void>) => Promise<void>;
  onSaved: (rules: AutoRequestRule[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState<number>(rule?.top ?? 10);
  const [busy, setBusy] = useState(false);
  const enabled = rule?.enabled ?? false;
  const save = (on: boolean) =>
    void run(async () => {
      setBusy(true);
      try {
        onSaved(await saveAutoRequest(api, target, on, top));
        setOpen(false);
      } finally {
        setBusy(false);
      }
    });
  return (
    <>
      <button
        type="button"
        className="discover-auto-request"
        aria-pressed={enabled}
        aria-haspopup="dialog"
        onClick={() => {
          setTop(rule?.top ?? 10);
          setOpen(true);
        }}
      >
        <Icon name="cloudDownload" />
        Auto request
      </button>
      {open && (
        <Modal title={`Auto request ${label}`} onClose={() => setOpen(false)}>
          <div className="auto-request-form">
            <p>
              The top movies on this list are requested and downloaded automatically. The list is
              checked every 6 hours.
            </p>
            <div className="auto-request-top" role="group" aria-label="Movies to request">
              {autoRequestTops.map((count) => (
                <button
                  key={count}
                  type="button"
                  aria-pressed={top === count}
                  disabled={busy}
                  onClick={() => setTop(count)}
                >
                  Top {count}
                </button>
              ))}
            </div>
            {rule?.last_run_at && (
              <p className="auto-request-status">
                {rule.requested} requested so far · Last checked{" "}
                {checked.format(new Date(rule.last_run_at))}
              </p>
            )}
            {rule?.last_error && (
              <p className="form-error" role="alert">
                {message(new ApiError(rule.last_error, 400))}
              </p>
            )}
            <div className="auto-request-actions">
              {enabled && (
                <button type="button" disabled={busy} onClick={() => save(false)}>
                  Turn off
                </button>
              )}
              <button type="button" className="primary" disabled={busy} onClick={() => save(true)}>
                {enabled ? "Save" : "Turn on"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
