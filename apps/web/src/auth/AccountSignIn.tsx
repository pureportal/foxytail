import { useEffect, useState } from "react";
import { SetupScreen, SignInScreen } from "@pureportal/auth-react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { AuthKit, authClient, privacyDetails } from "./AuthKit";

export function AccountSignIn({
  api,
  error: initialError,
  onAuthenticated,
}: {
  api: Api;
  error: string;
  onAuthenticated: (identity: Identity) => void;
}) {
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);
  const [error, setError] = useState(initialError);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setSetupRequired(null);
    void authClient.config().then(
      (config) => active && setSetupRequired(config.setup === "owner"),
      () => active && setError("Could not reach the server. Check that it is running and retry."),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  function signedIn() {
    setError("");
    void api.restore().then(onAuthenticated, (failure: unknown) => setError(message(failure)));
  }

  return (
    <main id="main-content" className="connection-page auth-page" tabIndex={-1}>
      {error && setupRequired !== null && <ErrorNotice message={error} />}
      {setupRequired === null ? (
        error && (
          <div className="auth-unreachable">
            <p className="form-error" role="alert">
              {error}
            </p>
            <button onClick={() => setAttempt((value) => value + 1)}>Retry</button>
          </div>
        )
      ) : (
        <AuthKit>
          {setupRequired ? (
            <SetupScreen privacyDetails={privacyDetails} onSignedIn={signedIn} />
          ) : (
            <SignInScreen returnTo="/" onSignedIn={signedIn} />
          )}
        </AuthKit>
      )}
    </main>
  );
}

export function SignInSetup({ onDone }: { onDone: () => void }) {
  return (
    <main id="main-content" className="connection-page auth-page" tabIndex={-1}>
      <AuthKit>
        <SetupScreen privacyDetails={privacyDetails} onSignedIn={onDone} />
      </AuthKit>
    </main>
  );
}
