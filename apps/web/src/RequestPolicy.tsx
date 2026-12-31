import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import {
  RequestPolicyEditor,
  RequestPolicyProfiles,
  requestPolicyProfileLabel,
} from "@foxytail/features";
import { SectionSpinner, Spinner } from "./Spinner";
import { useConfirm } from "./Confirmation";
import { DraftStatus } from "./DraftStatus";
import { SwitchRow } from "./settings/SwitchRow";
import "./request-policy.css";

function PolicyEditor({
  model,
  state,
  run,
}: {
  model: RequestPolicyEditor;
  state: ReturnType<RequestPolicyEditor["getSnapshot"]>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [saved, setSaved] = useState(false);
  const limit = useId();
  const busy = state.loading || state.saving;
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [model, run]);
  if (!state.policy) return <SectionSpinner label="Loading request policy" />;
  return (
    <form
      aria-label="Request policy"
      aria-busy={state.saving}
      data-unsaved={state.dirty || undefined}
      onChange={() => setSaved(false)}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          if (await model.save()) setSaved(true);
        });
      }}
    >
      <fieldset className="setting-rows" disabled={busy}>
        <SwitchRow
          label="Auto-approve requests"
          checked={state.autoApprove}
          onChange={(autoApprove) => model.setAutoApprove(autoApprove)}
        />
        <SwitchRow
          label="Unlimited"
          checked={state.unlimited}
          onChange={(unlimited) => model.setUnlimited(unlimited)}
        />
        {!state.unlimited && (
          <div className="setting-row">
            <div className="setting-row-text">
              <label htmlFor={limit}>Requests per 24 hours</label>
            </div>
            <div className="setting-row-control">
              <input
                id={limit}
                type="number"
                min={0}
                max={10000}
                step={1}
                required
                value={state.limit}
                onChange={(event) => model.setLimit(event.target.value)}
              />
            </div>
          </div>
        )}
      </fieldset>
      <div className="form-actions">
        <button className="primary" disabled={!state.canSave}>
          {state.saving && <Spinner />}
          Save
        </button>
        <DraftStatus
          dirty={state.dirty}
          saved={saved}
          busy={busy}
          onDiscard={() => void run(() => model.refresh())}
        />
      </div>
    </form>
  );
}

export function RequestPolicyAdministration({
  api,
  identity,
  run,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const directory = useMemo(
    () =>
      new RequestPolicyProfiles(api, {
        id: identity.profileId,
        name: identity.profileName,
        accountName: identity.profileName,
      }),
    [api, identity.profileId, identity.profileName],
  );
  const state = useSyncExternalStore(directory.subscribe, directory.getSnapshot);
  const [privateScope, setPrivateScope] = useState(false);
  const protectedRequests = privateScope && identity.unlocked;
  const selectedProfile = state.selected.id;
  const model = useMemo(
    () => new RequestPolicyEditor(api, selectedProfile, protectedRequests),
    [api, selectedProfile, protectedRequests],
  );
  const policyState = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const policyBusy = policyState.loading || policyState.saving;
  const choices = state.items.some((profile) => profile.id === state.selected.id)
    ? state.items
    : [state.selected, ...state.items];
  useEffect(() => {
    void run(() => directory.refresh());
    return () => directory.clear();
  }, [directory, run]);
  async function discardDraft() {
    return (
      !policyState.dirty ||
      (await confirm("Your unsaved changes will be discarded.", "Discard changes"))
    );
  }
  return (
    <section aria-label="Request policy" className="settings-section request-policy">
      {(state.nextCursor || state.hasPrevious || state.query) && (
        <div className="request-policy-search">
          <form
            aria-label="Find account"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => directory.search());
            }}
          >
            <label>
              Account search
              <input
                type="search"
                maxLength={200}
                value={state.search}
                onChange={(event) => directory.setSearch(event.target.value)}
              />
            </label>
            <button disabled={state.loading}>Search accounts</button>
          </form>
          <p className="reserved-line">
            {!state.loading && state.query && !state.items.length && (
              <span role="status">No accounts</span>
            )}
          </p>
          <nav className="actions" aria-label="Accounts">
            <button
              disabled={state.loading || !state.hasPrevious}
              onClick={() => void run(() => directory.previous())}
            >
              Previous accounts
            </button>
            <button
              disabled={state.loading || !state.nextCursor}
              onClick={() => void run(() => directory.next())}
            >
              Next accounts
            </button>
          </nav>
        </div>
      )}
      <label className="settings-field">
        Account
        <select
          value={selectedProfile}
          disabled={state.loading || policyBusy}
          onChange={(event) => {
            const profile = event.target.value;
            void run(async () => {
              if (await discardDraft()) directory.select(profile);
            });
          }}
        >
          {choices.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {requestPolicyProfileLabel(profile)}
            </option>
          ))}
        </select>
      </label>
      {identity.unlocked && (
        <div className="setting-rows">
          <SwitchRow
            label="Protected requests"
            checked={protectedRequests}
            disabled={policyBusy}
            onChange={(protectedRequests) =>
              void run(async () => {
                if (await discardDraft()) setPrivateScope(protectedRequests);
              })
            }
          />
        </div>
      )}
      <PolicyEditor
        key={`${selectedProfile}:${protectedRequests}`}
        model={model}
        state={policyState}
        run={run}
      />
    </section>
  );
}
