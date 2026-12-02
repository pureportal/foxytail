import { useCallback, useEffect, useId, useRef, useState } from "react";
import { auth_accounts, setup_status, type Api } from "@foxytail/sdk";
import type { Identity, Device, Library, components } from "@foxytail/contracts";
import { Icon } from "./Icon";
import { useMediaQuery } from "./useMediaQuery";
import { AdvancedSettingsProvider, useAdvancedPreference } from "./settings/advanced";
import { SettingsNav } from "./settings/SettingsNav";
import { SettingsApproval } from "./settings/SettingsApproval";
import { SettingsPanel } from "./settings/SettingsPanel";
import { settingsGroups, settingsSlug, type SettingsPageName } from "./settings/pages";
import { PageSpinner } from "./Spinner";
import "./settings.css";

const sharedDataPages = new Set<SettingsPageName>([
  "Libraries",
  "Users",
  "Devices",
  "Server",
  "Activity",
]);

export function Settings({
  api,
  identity,
  run,
  onIdentity,
  page: slug,
  onPage,
  changeServer,
  signOut,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  onIdentity: (identity: Identity) => void;
  page: string | null;
  onPage: (page: string | null) => void;
  changeServer: () => void;
  signOut: () => void;
}) {
  const [advanced, setAdvanced] = useAdvancedPreference();
  const compact = useMediaQuery("(max-width: 760px)");
  const groups = settingsGroups(identity.admin, advanced, identity.shared);
  const pages = groups.flatMap((group) => group.pages.map((entry) => entry.name));
  const page = pages.find((name) => settingsSlug(name) === slug) ?? (compact ? null : pages[0]!);
  const [devices, setDevices] = useState<Device[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [accounts, setAccounts] = useState<components["schemas"]["Account"][]>([]);
  const [busy, setBusy] = useState(false);
  const [publicUrl, setPublicUrl] = useState("");
  const [passwordMinLength, setPasswordMinLength] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const id = useId();
  const visited = useRef(new Set<SettingsPageName>());
  if (page) visited.current.add(page);
  const open = (name: SettingsPageName) =>
    onPage(!compact && name === pages[0] ? null : settingsSlug(name));
  const refresh = useCallback(async () => {
    if (identity.shared) {
      setLoaded(true);
      return;
    }
    const [devices, libraries] = await Promise.all([
      api.request<Device[]>("/api/v1/devices"),
      api.request<Library[]>("/api/v1/libraries"),
    ]);
    setDevices(devices);
    setLibraries(libraries);
    if (identity.admin) {
      const [connection, setup, accounts] = await Promise.all([
        api.request<{ public_url: string }>("/api/v1/server/connection-options"),
        setup_status(api),
        auth_accounts(api),
      ]);
      setPublicUrl(connection.public_url);
      setPasswordMinLength(setup.password_min_length);
      setAccounts(accounts);
    }
    setLoaded(true);
  }, [api, identity.admin, identity.shared]);
  const approved = identity.shared
    ? identity.device_settings === "open"
    : identity.settings_approved;
  useEffect(() => {
    if (approved) void run(refresh);
  }, [run, refresh, approved]);
  useEffect(() => {
    if (!identity.settings_until) return;
    const remaining = Date.parse(identity.settings_until) - Date.parse(identity.server_time);
    const timer = window.setTimeout(
      () => void run(async () => onIdentity(await api.restore())),
      Math.max(0, remaining) + 500,
    );
    return () => window.clearTimeout(timer);
  }, [api, run, onIdentity, identity.settings_until, identity.server_time]);
  if (!approved)
    return (
      <section className="settings-approval-page">
        <h1>Settings</h1>
        <SettingsApproval api={api} identity={identity} onIdentity={onIdentity} />
      </section>
    );
  return (
    <AdvancedSettingsProvider value={advanced}>
      <div className="settings-workspace">
        {compact && page ? (
          <div className="settings-page-heading">
            <button
              className="settings-back button-with-icon"
              aria-label="All settings"
              disabled={busy}
              onClick={() => onPage(null)}
            >
              <Icon name="back" />
              Settings
            </button>
            <h1>{page}</h1>
          </div>
        ) : (
          <h1>Settings</h1>
        )}
        <div className="settings-body">
          <div className="settings-sidebar" hidden={compact && page !== null}>
            <SettingsNav
              id={id}
              groups={groups}
              page={compact ? null : page}
              busy={busy}
              advanced={advanced}
              admin={identity.admin}
              onPage={open}
              onAdvanced={setAdvanced}
            />
          </div>
          {pages
            .filter((name) => visited.current.has(name))
            .map((name) => {
              const waiting = !loaded && sharedDataPages.has(name);
              return (
                <div
                  key={name}
                  role="tabpanel"
                  id={`${id}-${name}-panel`}
                  aria-labelledby={`${id}-${name}-tab`}
                  hidden={name !== page}
                  tabIndex={0}
                  className="settings-panel"
                  aria-busy={waiting}
                >
                  {waiting ? (
                    <PageSpinner label="Loading settings" />
                  ) : (
                    <SettingsPanel
                      page={name}
                      visible={name === page}
                      api={api}
                      identity={identity}
                      run={run}
                      onIdentity={onIdentity}
                      changeServer={changeServer}
                      signOut={signOut}
                      devices={devices}
                      libraries={libraries}
                      accounts={accounts}
                      publicUrl={publicUrl}
                      passwordMinLength={passwordMinLength}
                      refresh={refresh}
                      onBusy={setBusy}
                    />
                  )}
                </div>
              );
            })}
        </div>
      </div>
    </AdvancedSettingsProvider>
  );
}
