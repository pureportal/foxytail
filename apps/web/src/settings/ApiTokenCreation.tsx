import { useState } from "react";
import { auth_create_api_token, type Api } from "@foxytail/sdk";
import { message } from "@foxytail/features";
import { Spinner } from "../Spinner";

export function ApiTokenCreation({ api, onCreated }: { api: Api; onCreated: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [token, setToken] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    setSaving(true);
    setError("");
    try {
      const created = await auth_create_api_token(api, { name: name.trim() });
      setToken(created.token);
      await onCreated();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }
  if (token)
    return (
      <div className="device-configuration">
        <label>
          Token
          <input readOnly value={token} onFocus={(event) => event.target.select()} />
        </label>
        <p>Copy it now. It is not shown again.</p>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="row">
          <button
            className="primary"
            onClick={() => {
              void navigator.clipboard.writeText(token).then(
                () => setCopied(true),
                () => setError("Token could not be copied. Allow clipboard access and try again."),
              );
            }}
          >
            {copied ? "Token copied" : "Copy token"}
          </button>
        </div>
      </div>
    );
  return (
    <form
      className="device-configuration"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <label>
        Name
        <input
          value={name}
          maxLength={64}
          required
          disabled={saving}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="row">
        <button className="primary" disabled={saving || !name.trim()}>
          {saving && <Spinner />}
          Create
        </button>
      </div>
    </form>
  );
}
