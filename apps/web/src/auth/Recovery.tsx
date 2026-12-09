import { useState } from "react";
import { Spinner } from "../Spinner";

export function Recovery() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function recover(token: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/auth/setup/recover", {
        method: "POST",
        mode: "same-origin",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ token }),
      });
      if (response.ok) {
        window.location.replace("/");
        return;
      }
      setError(
        response.status === 429
          ? "Too many attempts. Wait a moment and try again."
          : "This recovery token is invalid or expired. Create a new one on the server.",
      );
    } catch {
      setError("Could not reach the server. Check that it is running and retry.");
    }
    setBusy(false);
  }

  return (
    <main id="main-content" className="connection-page" tabIndex={-1}>
      <section className="connection-card">
        <h1>Recover access</h1>
        <form
          aria-busy={busy}
          onSubmit={(event) => {
            event.preventDefault();
            void recover(String(new FormData(event.currentTarget).get("token") ?? "").trim());
          }}
        >
          <label>
            Recovery token
            <input
              name="token"
              required
              maxLength={256}
              autoComplete="one-time-code"
              autoCapitalize="none"
              spellCheck={false}
              disabled={busy}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy && <Spinner />}
            Sign in
          </button>
        </form>
      </section>
    </main>
  );
}
