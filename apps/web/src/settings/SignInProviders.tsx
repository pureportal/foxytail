import { useCallback, useEffect, useState } from "react";
import {
  allPages,
  delete_sign_in_provider,
  list_sign_in_providers,
  save_sign_in_provider,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import "./setting-row.css";

type SignInProvider = components["schemas"]["SignInProvider"];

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
    setProviders(await allPages((query) => list_sign_in_providers(api, query)));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  return (
    <section className="settings-section">
      <div className="settings-heading">
        <h3>Sign-in providers</h3>
        <ActionDialog label="Add provider" icon="plus">
          {(close) => (
            <ActionForm
              label="Add provider"
              success="Provider added."
              reset
              onSaved={close}
              action={async (data) => {
                await save_sign_in_provider(api, {
                  issuer: String(data.get("issuer")).trim(),
                  clientId: String(data.get("client_id")).trim(),
                  clientSecret: String(data.get("client_secret")),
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
        <ul className="setting-rows">
          {providers.map((provider) => (
            <li key={provider.id} className="setting-row">
              <div className="setting-row-text">
                <strong>{provider.issuer}</strong>
              </div>
              <button
                className="icon-button"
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
                    await delete_sign_in_provider(api, { id: provider.id });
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
