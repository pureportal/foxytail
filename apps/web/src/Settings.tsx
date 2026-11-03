import { useCallback, useEffect, useId, useRef, useState } from "react";
import { setup_status, type Api } from "@foxytail/sdk";
import type { Identity, Device, Library, Profile } from "@foxytail/contracts";
import { Icon } from "./Icon";
import { useMediaQuery } from "./useMediaQuery";
import { AdvancedSettingsProvider, useAdvancedPreference } from "./settings/advanced";
import { SettingsNav } from "./settings/SettingsNav";
import { SettingsPanel } from "./settings/SettingsPanel";
import { settingsGroups, settingsSlug, type SettingsPageName } from "./settings/pages";
import "./settings.css";

export function Settings({
  api,
  identity,
  run,
  mayLeave,
  onProfile,
  page: slug,
  onPage,
  changeServer,
  signOut,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  onProfile: (identity: Identity) => void;
  page: string | null;
  onPage: (page: string | null) => void;
  changeServer: () => void;
  signOut: () => void;
}) {
  const [advanced, setAdvanced] = useAdvancedPreference();
  const compact = useMediaQuery("(max-width: 760px)");
  const groups = settingsGroups(identity.admin, advanced);
  const pages = groups.flatMap((group) => group.pages.map((entry) => entry.name));
  const page = pages.find((name) => settingsSlug(name) === slug) ?? (compact ? null : pages[0]!);
  const [devices, setDevices] = useState<Device[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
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
    const [devices, libraries, profiles] = await Promise.all([
      api.request<Device[]>("/api/v1/devices"),
      api.request<Library[]>("/api/v1/libraries"),
      api.request<Profile[]>("/api/v1/profiles"),
    ]);
    setDevices(devices);
    setLibraries(libraries);
    setProfiles(profiles);
    if (identity.admin) {
      const [connection, setup] = await Promise.all([
        api.request<{ public_url: string }>("/api/v1/server/connection-options"),
        setup_status(api),
      ]);
      setPublicUrl(connection.public_url);
      setPasswordMinLength(setup.password_min_length);
    }
    setLoaded(true);
  }, [api, identity.admin]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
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
            .map((name) => (
              <div
                key={name}
                role="tabpanel"
                id={`${id}-${name}-panel`}
                aria-labelledby={`${id}-${name}-tab`}
                hidden={name !== page}
                tabIndex={0}
                className="settings-panel"
                aria-busy={name !== "Appearance" && name !== "Playback" && !loaded}
              >
                <SettingsPanel
                  page={name}
                  api={api}
                  identity={identity}
                  run={run}
                  mayLeave={mayLeave}
                  onProfile={onProfile}
                  changeServer={changeServer}
                  signOut={signOut}
                  devices={devices}
                  libraries={libraries}
                  profiles={profiles}
                  publicUrl={publicUrl}
                  passwordMinLength={passwordMinLength}
                  loaded={loaded}
                  refresh={refresh}
                  onBusy={setBusy}
                />
              </div>
            ))}
        </div>
      </div>
    </AdvancedSettingsProvider>
  );
}
