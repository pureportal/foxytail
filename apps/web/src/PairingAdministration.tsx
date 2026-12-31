import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import {
  PairingAdministration,
  pairingPolicyChanged,
  pairingEventLabels,
  type PairingPolicyDraft,
} from "@foxytail/features";
import type { components } from "@foxytail/contracts";
import { useConfirm } from "./Confirmation";
import { DraftStatus } from "./DraftStatus";
import { Icon } from "./Icon";
import { SwitchRow } from "./settings/SwitchRow";
import { SectionSpinner, Spinner } from "./Spinner";
import "./pairing-administration.css";

type PairingEvent = components["schemas"]["PairingEvent"];

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function actors(entry: PairingEvent) {
  const names = new Set([entry.accountName, entry.profileName]);
  return [...names, entry.actorName && !names.has(entry.actorName) && `By ${entry.actorName}`]
    .filter(Boolean)
    .join(" · ");
}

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
  const [settled, setSettled] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void run(() => model.refresh()).finally(() => setSettled(true));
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
                : { mode: "selected", accountIds: [...state.policy.approvers.accountIds] },
          }
        : null,
    );
  }, [state.policy]);
  useEffect(() => {
    onBusyChange?.(state.saving);
    return () => onBusyChange?.(false);
  }, [onBusyChange, state.saving]);
  const change = (next: PairingPolicyDraft) => {
    setSaved(false);
    setDraft(next);
  };
  const busy = state.loading || state.saving;
  const ready = settled && (state.policy ? draft !== null : !state.loading);
  const selected = draft?.approvers.mode === "selected" ? draft.approvers.accountIds : [];
  const dirty = !!draft && !!state.policy && pairingPolicyChanged(state.policy, draft);
  return (
    <section className="settings-section pairing-settings">
      <h3>Device pairing</h3>
      {!ready && <SectionSpinner label="Loading pairing settings" />}
      {ready && draft && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              if (
                await model.save(draft, (consequence) =>
                  confirm(consequence, "Change device pairing"),
                )
              )
                setSaved(true);
            });
          }}
        >
          <div className="setting-rows">
            <SwitchRow
              label="Allow new devices"
              checked={draft.enabled}
              disabled={busy}
              onChange={(enabled) => change({ ...draft, enabled })}
            />
          </div>
          <fieldset disabled={busy}>
            <legend>Approving accounts</legend>
            <label>
              <input
                type="radio"
                name="pairing-approvers"
                checked={draft.approvers.mode === "all"}
                onChange={() => change({ ...draft, approvers: { mode: "all" } })}
              />
              All accounts
            </label>
            <label>
              <input
                type="radio"
                name="pairing-approvers"
                checked={draft.approvers.mode === "selected"}
                onChange={() =>
                  change({ ...draft, approvers: { mode: "selected", accountIds: [] } })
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
                        change({
                          ...draft,
                          approvers: {
                            mode: "selected",
                            accountIds: event.target.checked
                              ? [...selected, account.id]
                              : selected.filter((id) => id !== account.id),
                          },
                        })
                      }
                    />
                    {account.name}
                  </label>
                ))}
                {selected.length >= 256 && <p>Choose up to 256 accounts.</p>}
              </div>
            )}
          </fieldset>
          <div className="form-actions">
            <button
              className="primary"
              disabled={busy || (draft.approvers.mode === "selected" && !selected.length) || !dirty}
            >
              {state.saving && <Spinner />}
              Save
            </button>
            <DraftStatus
              dirty={dirty}
              saved={saved}
              busy={busy}
              onDiscard={() => void run(() => model.refresh())}
            />
          </div>
        </form>
      )}
      {ready && (
        <div className="pairing-history">
          <button
            type="button"
            className="disclosure-trigger"
            disabled={busy || state.historyLoading}
            aria-expanded={state.historyVisible}
            onClick={() => void run(() => model.showHistory(!state.historyVisible))}
          >
            <Icon name="chevronRight" />
            Pairing history
          </button>
          {state.historyVisible && !!state.history.length && (
            <ul className="setting-rows">
              {state.history.map((entry) => (
                <li key={entry.id} className="setting-row">
                  <div className="setting-row-text">
                    <strong>{entry.deviceName}</strong>
                    <span>{actors(entry)}</span>
                  </div>
                  <div className="pairing-event">
                    <span>{pairingEventLabels[entry.event]}</span>
                    <time dateTime={entry.occurredAt}>{dateTime(entry.occurredAt)}</time>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {state.historyVisible && !state.historyLoading && !state.history.length && (
            <p className="muted">No pairing activity</p>
          )}
          {state.historyLoading && !state.history.length && (
            <SectionSpinner label="Loading pairing history" />
          )}
          {state.historyVisible && state.nextCursor !== null && (
            <button
              type="button"
              disabled={state.historyLoading || busy}
              onClick={() => void run(() => model.loadHistory(true))}
            >
              {state.historyLoading && <Spinner />}
              Show more
            </button>
          )}
        </div>
      )}
    </section>
  );
}
