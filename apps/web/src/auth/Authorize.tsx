import { useEffect, useMemo, useState } from "react";
import { Api, ApiError, decide_app_authorization, review_app_authorization } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { SectionSpinner, Spinner } from "../Spinner";
import { AccountSignIn } from "./AccountSignIn";

interface Request {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  state: string;
}

function authorizationRequest(search: string): Request | null {
  const parameters = new URLSearchParams(search);
  const value = (name: string) => parameters.get(name) ?? "";
  if (value("response_type") !== "code" || value("code_challenge_method") !== "S256") return null;
  const request: Request = {
    clientId: value("client_id"),
    redirectUri: value("redirect_uri"),
    codeChallenge: value("code_challenge"),
    codeChallengeMethod: "S256",
    state: value("state"),
  };
  return Object.values(request).every(Boolean) ? request : null;
}

export function Authorize() {
  const api = useMemo(() => new Api(), []);
  const request = useMemo(() => authorizationRequest(window.location.search), []);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [clientName, setClientName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    request ? "" : "This sign-in link is invalid. Start signing in again from the app.",
  );

  useEffect(() => {
    if (!request) return;
    void api.restore().then(setIdentity, (failure: unknown) => {
      if (failure instanceof ApiError && failure.status === 401) setSignedOut(true);
      else setError(message(failure));
    });
  }, [api, request]);

  useEffect(() => {
    if (!request || !identity) return;
    void review_app_authorization(api, {
      clientId: request.clientId,
      redirectUri: request.redirectUri,
    }).then(
      (review) => setClientName(review.clientName),
      (failure: unknown) =>
        setError(
          failure instanceof ApiError && failure.code === "invalid_authorization_request"
            ? "This sign-in link is invalid. Start signing in again from the app."
            : message(failure),
        ),
    );
  }, [api, request, identity]);

  async function decide(deny: boolean) {
    if (!request) return;
    setBusy(true);
    setError("");
    try {
      const decision = await decide_app_authorization(api, { ...request, deny });
      window.location.assign(decision.redirectUri);
    } catch (failure) {
      setError(message(failure));
      setBusy(false);
    }
  }

  if (signedOut && !identity)
    return (
      <AccountSignIn
        api={api}
        error=""
        onAuthenticated={(signedIn) => {
          setSignedOut(false);
          setIdentity(signedIn);
        }}
      />
    );
  return (
    <main id="main-content" className="connection-page" tabIndex={-1}>
      <section className="connection-card" aria-busy={busy}>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : !identity || !clientName ? (
          <SectionSpinner label="Loading" />
        ) : (
          <>
            <h1>Sign in to {clientName}</h1>
            <p className="server-address">{identity.profileName}</p>
            <div className="row">
              <button className="primary" disabled={busy} onClick={() => void decide(false)}>
                {busy && <Spinner />}
                Allow
              </button>
              <button disabled={busy} onClick={() => void decide(true)}>
                Deny
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
