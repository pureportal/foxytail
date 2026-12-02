import { useEffect, useRef, useState } from "react";
import { Api, ApiError, setup_status } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { SectionSpinner, Spinner } from "./Spinner";
import { Icon } from "./Icon";

interface Props {
  api: Api;
  error: string;
  onAuthenticated: (identity: Identity) => void;
}

export function SignIn({ api, error: initialError, onAuthenticated }: Props) {
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);
  const [passwordMinLength, setPasswordMinLength] = useState<number>();
  const [error, setError] = useState(initialError);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const inFlight = useRef(false);

  useEffect(() => {
    const current = ++generation.current;
    setSetupRequired(null);
    setError(initialError);
    setPending(false);
    inFlight.current = false;
    void setup_status(api)
      .then((status) => {
        if (current === generation.current) {
          setSetupRequired(status.required);
          setPasswordMinLength(status.password_min_length);
        }
      })
      .catch(() => {
        if (current === generation.current)
          setError("Could not reach the server. Check that it is running and retry.");
      });
    return () => {
      generation.current++;
    };
  }, [api, attempt, initialError]);

  async function submit(data: FormData) {
    if (inFlight.current || setupRequired === null) return;
    const current = generation.current;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      const username = String(data.get("username"));
      const password = String(data.get("password"));
      const identity = setupRequired
        ? await api.createFirstAccount(username, password)
        : await api.signIn(username, password);
      if (current === generation.current) onAuthenticated(identity);
    } catch (error) {
      if (current !== generation.current) return;
      setError(
        error instanceof ApiError && error.code === "password_too_short"
          ? `Use at least ${passwordMinLength} characters.`
          : message(error),
      );
      if (setupRequired) {
        try {
          const status = await setup_status(api);
          if (current === generation.current) {
            setSetupRequired(status.required);
            setPasswordMinLength(status.password_min_length);
          }
        } catch {
          if (error instanceof ApiError && error.code === "setup_complete") setSetupRequired(false);
        }
      }
    } finally {
      if (current === generation.current) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  return (
    <main className="connection-page">
      <section className="connection-card" aria-busy={setupRequired === null && !error}>
        <h1>
          {setupRequired
            ? "Create administrator account"
            : setupRequired === null
              ? "Connecting…"
              : "Sign in"}
        </h1>
        <p className="server-address">
          {api.origin ||
            (import.meta.env.DEV ? import.meta.env.DEV_SERVER_ORIGIN : window.location.origin)}
        </p>
        {setupRequired === null && !error && <SectionSpinner label="Connecting" />}
        {setupRequired === null ? (
          error && (
            <>
              <p className="form-error" role="alert">
                {error}
              </p>
              <button onClick={() => setAttempt((value) => value + 1)}>Retry</button>
            </>
          )
        ) : (
          <form
            aria-busy={pending}
            onSubmit={(event) => {
              event.preventDefault();
              void submit(new FormData(event.currentTarget));
            }}
          >
            <label>
              Username
              <input
                name="username"
                autoComplete="username"
                maxLength={64}
                required
                disabled={pending}
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={setupRequired ? "new-password" : "current-password"}
                minLength={setupRequired ? passwordMinLength : undefined}
                maxLength={1024}
                required
                disabled={pending}
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary button-with-icon" disabled={pending}>
              {pending ? <Spinner /> : <Icon name="signIn" />}
              {setupRequired ? "Create account" : "Sign in"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
