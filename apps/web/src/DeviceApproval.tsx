import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  allPages,
  ApiError,
  approve_device_pairing,
  get_device_pairing,
  list_accounts,
  type Api,
} from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { ErrorNotice } from "./ErrorNotice";
import { Spinner } from "./Spinner";

type Review = components["schemas"]["DeviceReview"];
type Account = components["schemas"]["Account"];

const userCode = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-?[BCDFGHJKLMNPQRSTVWXZ]{4}$/;

export function DeviceApproval({
  api,
  identity,
  run: report,
  initialCode,
  onChanged,
  onBusyChange,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  initialCode?: string;
  onChanged?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const client = useMemo(
    () => api.sessionClient(),
    [api, identity.sessionId, identity.profileId, identity.permissionsVersion],
  );
  const generation = useRef(0);
  const inFlight = useRef(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<Review | null>(null);
  const [shared, setShared] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [viewers, setViewers] = useState<string[]>([]);
  useEffect(() => {
    if (!identity.admin || !pending) return;
    let active = true;
    void allPages((query) => list_accounts(client, query)).then(
      (found) => {
        if (!active) return;
        setAccounts(found);
        setViewers(found.map((account) => account.id));
      },
      (error: unknown) => active && setError(message(error)),
    );
    return () => {
      active = false;
    };
  }, [client, identity.admin, pending]);
  const [operation, setOperation] = useState<"review" | "approve" | "deny" | null>(null);
  const busy = operation !== null;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const perform = useCallback(
    (action: "review" | "approve" | "deny", work: (current: number) => Promise<void>) => {
      if (inFlight.current) return;
      const current = generation.current;
      inFlight.current = true;
      setOperation(action);
      setError("");
      void report(async () => {
        try {
          await work(current);
        } catch (error) {
          if (current !== generation.current) return;
          if (
            error instanceof ApiError &&
            (error.status === 404 || error.code === "invalid_or_expired_code")
          ) {
            setPending(null);
            setError("The code is invalid or expired. Enter a new device code.");
          } else setError(message(error));
        } finally {
          if (current === generation.current) {
            inFlight.current = false;
            setOperation(null);
          }
        }
      });
    },
    [report],
  );
  const review = useCallback(
    async (value: string, current: number) => {
      const device = await get_device_pairing(client, { code: value });
      if (current !== generation.current) return;
      setShared(false);
      setResult("");
      setPending(device);
    },
    [client],
  );
  useEffect(() => {
    generation.current++;
    inFlight.current = false;
    setOperation(null);
    setPending(null);
    setResult("");
    const value = initialCode?.toUpperCase() ?? "";
    const valid = userCode.test(value);
    setCode(value.length <= 9 ? value : "");
    setError(
      value && !valid
        ? "Device code is invalid; enter the eight characters shown on your device."
        : "",
    );
    if (valid) perform("review", (current) => review(value, current));
    return () => {
      generation.current++;
    };
  }, [initialCode, review, perform]);

  function decide(deny: boolean) {
    if (!pending) return;
    const wanted = pending.userCode;
    perform(deny ? "deny" : "approve", async (current) => {
      await approve_device_pairing(client, {
        userCode: wanted,
        deny,
        ...(!deny && shared ? { viewers } : {}),
      });
      if (current !== generation.current) return;
      setPending(null);
      setCode("");
      setResult(deny ? "Device denied" : "Device approved");
      onChanged?.();
    });
  }

  return (
    <div className="device-approval" aria-busy={busy}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          perform("review", (current) => review(code, current));
        }}
      >
        <label>
          Device code
          <input
            value={code}
            onChange={(event) => {
              setCode(event.target.value.toUpperCase());
              setPending(null);
              setResult("");
              setError("");
            }}
            minLength={8}
            maxLength={9}
            pattern="[B-DF-HJ-NP-TV-XZb-df-hj-np-tv-xz]{4}-?[B-DF-HJ-NP-TV-XZb-df-hj-np-tv-xz]{4}"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            required
            disabled={busy}
          />
        </label>
        <button disabled={busy}>{operation === "review" && <Spinner />}Review device</button>
      </form>
      {error && <ErrorNotice message={error} />}
      {pending && (
        <div className="device-consent">
          <h3>{pending.deviceName}</h3>
          {identity.admin && (
            <fieldset className="device-mode" disabled={busy}>
              <legend>Who uses this device</legend>
              <label>
                <input type="radio" checked={!shared} onChange={() => setShared(false)} />
                Only {identity.profileName}
              </label>
              <label>
                <input
                  type="radio"
                  checked={shared}
                  disabled={accounts.length === 0}
                  onChange={() => setShared(true)}
                />
                Shared
              </label>
            </fieldset>
          )}
          {shared && (
            <fieldset className="access-options" disabled={busy}>
              <legend>Accounts on this device</legend>
              {accounts.map((account) => (
                <label key={account.id}>
                  <input
                    type="checkbox"
                    checked={viewers.includes(account.id)}
                    onChange={(event) =>
                      setViewers((current) =>
                        event.target.checked
                          ? [...current, account.id]
                          : current.filter((id) => id !== account.id),
                      )
                    }
                  />
                  {account.name}
                </label>
              ))}
            </fieldset>
          )}
          <div className="row">
            <button
              className="primary"
              disabled={busy || (shared && viewers.length === 0)}
              onClick={() => decide(false)}
            >
              {operation === "approve" && <Spinner />}
              Approve device
            </button>
            <button disabled={busy} onClick={() => decide(true)}>
              {operation === "deny" && <Spinner />}
              Deny device
            </button>
          </div>
        </div>
      )}
      {result && <p role="status">{result}</p>}
    </div>
  );
}
