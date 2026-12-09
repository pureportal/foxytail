import { useCallback, useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";

type SignInProvider = components["schemas"]["SignInProvider"];

const providersPath = "/api/v1/server/sign-in-providers";

export function SignInProviders({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const [providers, setProviders] = useState<SignInProvider[]>([]);
  const refresh = useCallback(async () => {
    setProviders(await api.request<SignInProvider[]>(providersPath));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  return (
    <section className="settings-section">
      <div className="section-heading">
        <h2>Sign-in providers</h2>
        <ActionDialog label="Add provider" icon="plus">
          {(close) => (
            <ActionForm
              label="Add provider"
              success="Provider added."
              reset
              onSaved={close}
              action={async (data) => {
                await api.request(providersPath, "POST", {
                  issuer: String(data.get("issuer")).trim(),
                  client_id: String(data.get("client_id")).trim(),
                  client_secret: String(data.get("client_secret")),
                });
                await refresh();
              }}
            >
              <label>
                Issuer URL
                <input name="issuer" type="url" required maxLength={2048} autoComplete="off" />
              </label>
              <label>
                Client ID
                <input name="client_id" required maxLength={512} autoComplete="off" />
              </label>
              <label>
                Client secret
                <input
                  name="client_secret"
                  type="password"
                  required
                  maxLength={4096}
                  autoComplete="off"
                />
              </label>
            </ActionForm>
          )}
        </ActionDialog>
      </div>
      {providers.length > 0 && (
        <ul className="settings-list">
          {providers.map((provider) => (
            <li key={provider.id} className="row">
              <span>{provider.issuer}</span>
              <button
                className="button-with-icon danger"
                aria-label={`Remove ${provider.issuer}`}
                onClick={() =>
                  void run(async () => {
                    if (
                      !(await confirm(
                        `People who sign in with ${provider.issuer} can no longer use it.`,
                        "Remove provider",
                      ))
                    )
                      return;
                    await api.request(`${providersPath}/${provider.id}`, "DELETE");
                    await refresh();
                  })
                }
              >
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
