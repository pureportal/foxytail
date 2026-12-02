import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import {
  PairingAdministration,
  pairingPolicyChanged,
  pairingEventLabels,
  type PairingPolicyDraft,
} from "@foxytail/features";
import { SectionSpinner, Spinner } from "./Spinner";
import { useConfirm } from "./Confirmation";

export function PairingAdministrationPanel({
  api,
  run,
  onBusyChange,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
}) {
  const confirm = useConfirm();
  const model = useMemo(() => new PairingAdministration(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [draft, setDraft] = useState<PairingPolicyDraft | null>(null);
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [model, run]);
  useEffect(() => {
    setDraft(
      state.policy
        ? {
            enabled: state.policy.enabled,
            approvers:
              state.policy.approvers.mode === "all"
                ? { mode: "all" }
                : { mode: "selected", account_ids: [...state.policy.approvers.account_ids] },
          }
        : null,
    );
  }, [state.policy]);
  useEffect(() => {
    onBusyChange?.(state.saving);
    return () => onBusyChange?.(false);
  }, [onBusyChange, state.saving]);
  const busy = state.loading || state.saving;
  const selected = draft?.approvers.mode === "selected" ? draft.approvers.account_ids : [];
  return (
    <section className="pairing-settings">
      <h2>Device pairing</h2>
      {state.loading && <SectionSpinner label="Loading pairing settings" />}
      {draft && state.policy && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await model.save(draft, (consequence) =>
                confirm(consequence, "Change device pairing"),
              );
            });
          }}
        >
          <fieldset disabled={busy}>
            <label>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
              />
              Allow new devices
            </label>
            <fieldset>
              <legend>Approving accounts</legend>
              <label>
                <input
                  type="radio"
                  name="pairing-approvers"
                  checked={draft.approvers.mode === "all"}
                  onChange={() => setDraft({ ...draft, approvers: { mode: "all" } })}
                />
                All accounts
              </label>
              <label>
                <input
                  type="radio"
                  name="pairing-approvers"
                  checked={draft.approvers.mode === "selected"}
                  onChange={() =>
                    setDraft({ ...draft, approvers: { mode: "selected", account_ids: [] } })
                  }
                />
                Selected accounts
              </label>
              {draft.approvers.mode === "selected" && (
                <div className="pairing-accounts">
                  {state.accounts.map((account) => (
                    <label key={account.id}>
                      <input
                        type="checkbox"
                        checked={selected.includes(account.id)}
                        disabled={!selected.includes(account.id) && selected.length >= 256}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            approvers: {
                              mode: "selected",
                              account_ids: event.target.checked
                                ? [...selected, account.id]
                                : selected.filter((id) => id !== account.id),
                            },
                          })
                        }
                      />
                      {account.username}
                    </label>
                  ))}
                  {selected.length >= 256 && <p>Choose up to 256 accounts.</p>}
                </div>
              )}
            </fieldset>
          </fieldset>
          <button
            disabled={
              busy ||
              (draft.approvers.mode === "selected" && !selected.length) ||
              !pairingPolicyChanged(state.policy, draft)
            }
          >
            {state.saving ? <Spinner label="Saving pairing settings" /> : "Save pairing settings"}
          </button>
        </form>
      )}
      <div className="row">
        <button disabled={busy} onClick={() => void run(() => model.refresh())}>
          Refresh pairing settings
        </button>
        <button
          disabled={busy || state.historyLoading}
          aria-expanded={state.historyVisible}
          onClick={() => void run(() => model.showHistory(!state.historyVisible))}
        >
          {state.historyVisible ? "Hide pairing history" : "Pairing history"}
        </button>
      </div>
      {state.historyVisible && (
        <>
          <button
            disabled={state.historyLoading || busy}
            onClick={() => void run(() => model.loadHistory(false))}
          >
            Refresh pairing history
          </button>
          {!!state.history.length && (
            <div className="pairing-history">
              <table>
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Event</th>
                    <th>Account</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {state.history.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.device_name}</td>
                      <td>
                        {pairingEventLabels[entry.event]}
                        {entry.administration && (
                          <span className="pairing-access">Administration</span>
                        )}
                      </td>
                      <td>
                        {entry.account_name}
                        {entry.profile_name && (
                          <span className="pairing-access">{entry.profile_name}</span>
                        )}
                        {entry.actor_name && entry.actor_name !== entry.account_name && (
                          <span className="pairing-access">By {entry.actor_name}</span>
                        )}
                      </td>
                      <td>
                        <time dateTime={entry.occurred_at}>
                          {new Date(entry.occurred_at).toLocaleString()}
                        </time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!state.historyLoading && !state.history.length && <p>No pairing activity.</p>}
          {state.historyLoading && <SectionSpinner label="Loading pairing history" />}
          {state.nextCursor !== null && (
            <button
              disabled={state.historyLoading || busy}
              onClick={() => void run(() => model.loadHistory(true))}
            >
              More pairing activity
            </button>
          )}
        </>
      )}
    </section>
  );
}
