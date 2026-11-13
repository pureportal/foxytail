import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Spinner } from "./Spinner";

type Review = components["schemas"]["PairingReview"];
type Account = components["schemas"]["Account"];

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
    [api, identity.session_id, identity.profile_id, identity.permissions_version],
  );
  const generation = useRef(0);
  const inFlight = useRef(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<Review | null>(null);
  const [administration, setAdministration] = useState(false);
  const [shared, setShared] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [viewers, setViewers] = useState<string[]>([]);
  useEffect(() => {
    if (!identity.admin || !pending) return;
    let active = true;
    void client.request<Account[]>("/api/v1/accounts").then(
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
      const device = await client.request<Review>(
        `/api/v1/auth/device/challenge?code=${encodeURIComponent(value)}`,
      );
      if (current !== generation.current) return;
      setAdministration(false);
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
    setAdministration(false);
    setResult("");
    const value = initialCode?.toUpperCase() ?? "";
    const valid = /^[A-F0-9]{8}$/.test(value);
    setCode(value.length <= 8 ? value : "");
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
    const wanted = pending.user_code;
    perform(deny ? "deny" : "approve", async (current) => {
      await client.request("/api/v1/auth/device/approve", "POST", {
        user_code: wanted,
        deny,
        administration: !deny && !shared && administration,
        ...(!deny && shared ? { viewers } : {}),
      });
      if (current !== generation.current) return;
      setPending(null);
      setCode("");
      setAdministration(false);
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
            maxLength={8}
            pattern="[0-9A-Fa-f]{8}"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            required
            disabled={busy}
          />
        </label>
        <button disabled={busy}>{operation === "review" && <Spinner />}Review device</button>
      </form>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {pending && (
        <div className="device-consent">
          <h3>{pending.device_name}</h3>
          {identity.admin && (
            <fieldset className="device-mode" disabled={busy}>
              <legend>Who uses this device</legend>
              <label>
                <input type="radio" checked={!shared} onChange={() => setShared(false)} />
                Only {identity.profile_name}
              </label>
              <label>
                <input type="radio" checked={shared} onChange={() => setShared(true)} />
                Shared
              </label>
            </fieldset>
          )}
          {identity.admin && !shared && (
            <label>
              <input
                type="checkbox"
                checked={administration}
                onChange={(event) => setAdministration(event.target.checked)}
                disabled={busy}
              />
              Administration
            </label>
          )}
          {administration && !shared && <p>Allows this device to manage the server.</p>}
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
