import { useEffect, useState } from "react";
import { SetupScreen, SignInScreen } from "@pureportal/auth-react";
import { setup_status, type Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { SectionSpinner } from "../Spinner";
import { AuthKit, legal } from "./AuthKit";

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
    void setup_status(api).then(
      (status) => active && setSetupRequired(status.required),
      () => active && setError("Could not reach the server. Check that it is running and retry."),
    );
    return () => {
      active = false;
    };
  }, [api, attempt]);

  function signedIn() {
    setError("");
    void api.restore().then(onAuthenticated, (failure: unknown) => setError(message(failure)));
  }

  return (
    <main id="main-content" className="connection-page auth-page" tabIndex={-1}>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {setupRequired === null ? (
        error ? (
          <button onClick={() => setAttempt((value) => value + 1)}>Retry</button>
        ) : (
          <SectionSpinner label="Connecting" />
        )
      ) : (
        <AuthKit>
          {setupRequired ? (
            <SetupScreen onSignedIn={signedIn} />
          ) : (
            <SignInScreen legal={legal} returnTo="/" onSignedIn={signedIn} />
          )}
        </AuthKit>
      )}
    </main>
  );
}
