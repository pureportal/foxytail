import { useCallback, useEffect, useMemo, useState } from "react";
import { Api } from "@foxytail/sdk";
import { SectionSpinner } from "../Spinner";
import { AccountSignIn } from "./AccountSignIn";

type Scope = "mcp:read" | "mcp:write" | "mcp:execute";

type Trust =
  | { kind: "verified"; domain: string }
  | { kind: "desktop" }
  | { kind: "unverified"; redirectHost: string };

type ReadyDetails = {
  state: "ready";
  requestId: string;
  csrf: string;
  clientName: string;
  logoUri: string | null;
  trust: Trust;
  scopes: Scope[];
  accountName: string;
};

type Details =
  | ReadyDetails
  | { state: "redirect"; location: string }
  | { state: "invalid"; message: string };

const SCOPE_LABELS: Record<Scope, string> = {
  "mcp:read": "See your library, requests and downloads",
  "mcp:write": "Request titles, change your library and control playback",
  "mcp:execute": "Send events to other services",
};

function trustLine(trust: Trust): string {
  if (trust.kind === "verified") return `Sends you back to ${trust.domain}`;
  if (trust.kind === "desktop") return "Desktop app on this device";
  return `Unverified app · sends you back to ${trust.redirectHost}`;
}

export function Consent() {
  const api = useMemo(() => new Api(), []);
  const request = useMemo(
    () => new URLSearchParams(window.location.search).get("request") ?? "",
    [],
  );
  const [details, setDetails] = useState<ReadyDetails | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState(request ? "" : "This link is invalid. Connect the app again.");

  const load = useCallback(async () => {
    const response = await fetch(`/oauth/consent/details?request=${encodeURIComponent(request)}`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (response.status === 401) return setSignedOut(true);
    if (!response.ok) return setError("This link is invalid. Connect the app again.");
    const loaded = (await response.json()) as Details;
    if (loaded.state === "redirect") return window.location.replace(loaded.location);
    if (loaded.state === "invalid") return setError(loaded.message);
    setDetails(loaded);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    load().catch(() => setError("Could not reach the server. Check that it is running and retry."));
  }, [load, request]);

  if (signedOut)
    return (
      <AccountSignIn
        api={api}
        error=""
        onAuthenticated={() => {
          setSignedOut(false);
          void load();
        }}
      />
    );
  return (
    <main id="main-content" className="connection-page" tabIndex={-1}>
      <section className="connection-card consent">
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : !details ? (
          <SectionSpinner label="Loading" />
        ) : (
          <>
            {details.logoUri && <img src={details.logoUri} alt="" width={48} height={48} />}
            <h1>Allow {details.clientName}?</h1>
            <p className="server-address">{trustLine(details.trust)}</p>
            <form method="post" action="/oauth/consent">
              <input type="hidden" name="request" value={details.requestId} />
              <input type="hidden" name="csrf" value={details.csrf} />
              <fieldset className="access-options">
                <legend>{details.accountName}</legend>
                {details.scopes.map((scope) =>
                  scope === "mcp:read" ? (
                    <label key={scope}>
                      <input type="checkbox" checked disabled />
                      <input type="hidden" name="scope" value={scope} />
                      {SCOPE_LABELS[scope]}
                    </label>
                  ) : (
                    <label key={scope}>
                      <input type="checkbox" name="scope" value={scope} defaultChecked />
                      {SCOPE_LABELS[scope]}
                    </label>
                  ),
                )}
              </fieldset>
              <div className="row">
                <button className="primary" name="decision" value="allow">
                  Allow
                </button>
                <button name="decision" value="deny">
                  Deny
                </button>
              </div>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
