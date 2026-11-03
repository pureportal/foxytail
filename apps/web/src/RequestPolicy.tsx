import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import {
  RequestPolicyEditor,
  RequestPolicyProfiles,
  requestPolicyProfileLabel,
} from "@foxytail/features";
import { Spinner } from "./Spinner";
import { useConfirm } from "./Confirmation";
import { Icon } from "./Icon";
import "./request-policy.css";

function PolicyEditor({
  model,
  state,
  discardDraft,
  run,
}: {
  model: RequestPolicyEditor;
  state: ReturnType<RequestPolicyEditor["getSnapshot"]>;
  discardDraft: () => Promise<boolean>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [saved, setSaved] = useState(false);
  const busy = state.loading || state.saving;
  const reload = () =>
    void run(async () => {
      if (!(await discardDraft())) return;
      setSaved(false);
      await model.refresh();
    });
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [model, run]);
  return (
    <>
      {state.loading && <Spinner label="Loading request policy" />}
      {state.policy && (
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
          <fieldset disabled={busy}>
            <label className="request-policy-checkbox">
              <input
                type="checkbox"
                checked={state.autoApprove}
                onChange={(event) => model.setAutoApprove(event.target.checked)}
              />
              Auto-approve requests
            </label>
            <label className="request-policy-checkbox">
              <input
                type="checkbox"
                checked={state.unlimited}
                onChange={(event) => model.setUnlimited(event.target.checked)}
              />
              Unlimited
            </label>
            {!state.unlimited && (
              <label>
                Requests per 24 hours
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  required
                  value={state.limit}
                  onChange={(event) => model.setLimit(event.target.value)}
                />
              </label>
            )}
          </fieldset>
          <div className="form-actions">
            <button className="primary" disabled={!state.canSave}>
              {state.saving && <Spinner />}
              Save policy
            </button>
            <button type="button" disabled={busy} onClick={reload}>
              Reload policy
            </button>
            {saved && <span role="status">Policy saved.</span>}
          </div>
        </form>
      )}
      {!state.policy && !state.loading && (
        <button disabled={busy} onClick={reload}>
          Reload policy
        </button>
      )}
    </>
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
        id: identity.profile_id,
        name: identity.profile_name,
        account_name: identity.username,
      }),
    [api, identity.profile_id, identity.profile_name, identity.username],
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
    <section aria-label="Request policy" className="request-policy-settings">
      <div className="section-heading">
        <h2>Request policy</h2>
        <button
          className="icon-button"
          aria-label="Refresh profiles"
          disabled={state.loading}
          onClick={() => void run(() => directory.refresh())}
        >
          <Icon name="refresh" />
        </button>
      </div>
      {(state.nextCursor || state.hasPrevious || state.query) && (
        <>
          <form
            aria-label="Find request profile"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => directory.search());
            }}
          >
            <label>
              Profile search
              <input
                type="search"
                maxLength={200}
                value={state.search}
                onChange={(event) => directory.setSearch(event.target.value)}
              />
            </label>
            <button disabled={state.loading}>Search profiles</button>
          </form>
          <nav className="actions" aria-label="Request profiles">
            <button
              disabled={state.loading || !state.hasPrevious}
              onClick={() => void run(() => directory.previous())}
            >
              Previous profiles
            </button>
            <button
              disabled={state.loading || !state.nextCursor}
              onClick={() => void run(() => directory.next())}
            >
              Next profiles
            </button>
          </nav>
        </>
      )}
      {state.loading && <Spinner label="Loading request profiles" />}
      {!state.loading && state.query && !state.items.length && <p role="status">No profiles</p>}
      <label>
        Request profile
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
        <label className="request-policy-checkbox">
          <input
            type="checkbox"
            checked={protectedRequests}
            disabled={policyBusy}
            onChange={(event) => {
              const protectedRequests = event.target.checked;
              void run(async () => {
                if (await discardDraft()) setPrivateScope(protectedRequests);
              });
            }}
          />
          Protected requests
        </label>
      )}
      <PolicyEditor
        key={`${selectedProfile}:${protectedRequests}`}
        model={model}
        state={policyState}
        discardDraft={discardDraft}
        run={run}
      />
    </section>
  );
}
