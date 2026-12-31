import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  allPages,
  connectionOptions,
  list_accounts,
  list_devices,
  list_libraries,
  type Api,
} from "@foxytail/sdk";
import type { Identity, Device, Library, components } from "@foxytail/contracts";
import { LoadRetry } from "./LoadRetry";
import { useDetailScroll } from "./useDetailScroll";
import { useMediaQuery } from "./useMediaQuery";
import { AdvancedSettingsProvider, useAdvancedPreference } from "./settings/advanced";
import { SettingsNav } from "./settings/SettingsNav";
import { SettingsLock } from "./settings/SettingsLock";
import { SettingsPage } from "./settings/SettingsPage";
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
  onBack,
  changeServer,
  signOut,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  onIdentity: (identity: Identity) => void;
  page: string | null;
  onPage: (page: string | null, replace: boolean) => void;
  onBack: () => void;
  changeServer: () => void;
  signOut: () => void;
}) {
  const [advanced, setAdvanced] = useAdvancedPreference();
  const compact = useMediaQuery("(max-width: 760px)");
  const groups = settingsGroups(identity.admin, advanced, identity.shared, identity.child);
  const pages = groups.flatMap((group) => group.pages.map((entry) => entry.name));
  const page = pages.find((name) => settingsSlug(name) === slug) ?? (compact ? null : pages[0]!);
  const [devices, setDevices] = useState<Device[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [accounts, setAccounts] = useState<components["schemas"]["Account"][]>([]);
  const [busy, setBusy] = useState(false);
  const [publicUrl, setPublicUrl] = useState("");
  const [loaded, setLoaded] = useState(false);
  const id = useId();
  const visited = useRef(new Set<SettingsPageName>());
  if (page) visited.current.add(page);
  const keepScroll = useDetailScroll(slug);
  const open = (name: SettingsPageName) => {
    if (compact) keepScroll();
    onPage(!compact && name === pages[0] ? null : settingsSlug(name), !compact);
  };
  const refresh = useCallback(async () => {
    if (identity.shared) {
      setLoaded(true);
      return;
    }
    const [devices, libraries] = await Promise.all([
      allPages((query) => list_devices(api, query)),
      allPages((query) => list_libraries(api, query)),
    ]);
    setDevices(devices);
    setLibraries(libraries);
    if (identity.admin) {
      const [connection, accounts] = await Promise.all([
        connectionOptions(api),
        allPages((query) => list_accounts(api, query)),
      ]);
      setPublicUrl(connection.public_url);
      setAccounts(accounts);
    }
    setLoaded(true);
  }, [api, identity.admin, identity.shared]);
  const locked = identity.shared && identity.deviceSettings !== "open";
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    if (!identity.shared || !identity.settingsUntil) return;
    const remaining = Date.parse(identity.settingsUntil) - Date.parse(identity.serverTime);
    const timer = window.setTimeout(
      () => void run(async () => onIdentity(await api.restore())),
      Math.max(0, remaining) + 500,
    );
    return () => window.clearTimeout(timer);
  }, [api, run, onIdentity, identity.shared, identity.settingsUntil, identity.serverTime]);
  if (locked) return <SettingsLock api={api} identity={identity} onIdentity={onIdentity} />;
  return (
    <AdvancedSettingsProvider value={advanced}>
      <div className="settings-workspace">
        {(!compact || !page) && <h1>Settings</h1>}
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
                  id={`${id}-${settingsSlug(name)}-panel`}
                  aria-labelledby={`${id}-${settingsSlug(name)}-tab`}
                  hidden={name !== page}
                  tabIndex={0}
                  className="settings-panel"
                  aria-busy={waiting}
                >
                  <SettingsPage title={name} onBack={compact ? onBack : null} backDisabled={busy}>
                    {waiting ? (
                      <PageSpinner label="Loading settings" />
                    ) : (
                      <LoadRetry>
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
                          refresh={refresh}
                          onBusy={setBusy}
                        />
                      </LoadRetry>
                    )}
                  </SettingsPage>
                </div>
              );
            })}
        </div>
      </div>
    </AdvancedSettingsProvider>
  );
}
