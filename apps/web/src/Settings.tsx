import { useCallback, useEffect, useId, useRef, useState } from "react";
import { setup_status, type Api } from "@foxytail/sdk";
import type { Identity, Device, Library, Profile } from "@foxytail/contracts";
import { IntegrationSettings } from "./IntegrationSettings";
import { Credits } from "./Credits";
import { RequestPolicyAdministration } from "./RequestPolicy";
import { ProfileSettings } from "./settings/Profiles";
import { LibrarySettings } from "./settings/Libraries";
import { StorageSettings } from "./settings/Storage";
import { DecisionSettings } from "./settings/Decisions";
import { NamingSettings } from "./settings/Naming";
import { DeviceSettings } from "./settings/Devices";
import { ConnectionSettings } from "./settings/Connection";
import { PlaybackCacheSettings } from "./settings/PlaybackCache";
import { PlaybackSettings } from "./settings/Playback";
import "./settings.css";
import { version } from "../package.json";
import { Appearance } from "./theme/Appearance";

const pages = [
  "Profiles",
  "Libraries",
  "Storage",
  "Decisions",
  "Naming",
  "Requests",
  "Devices",
  "Server",
  "Appearance",
  "Playback",
  "About",
] as const;
type SettingsPage = (typeof pages)[number];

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
  const visiblePages = pages.filter(
    (name) =>
      identity.admin || ["Profiles", "Appearance", "Playback", "Devices", "About"].includes(name),
  );
  const requested = visiblePages.find((name) => name.toLowerCase() === slug);
  const page = requested ?? "Profiles";
  const opened = useRef(new Set<SettingsPage>());
  opened.current.add(page);
  const setPage = (name: SettingsPage) => onPage(name === "Profiles" ? null : name.toLowerCase());
  const [devices, setDevices] = useState<Device[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [approving, setApproving] = useState(false);
  const [invitationBusy, setInvitationBusy] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [publicUrl, setPublicUrl] = useState("");
  const [passwordMinLength, setPasswordMinLength] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [decisionVersion, setDecisionVersion] = useState(0);
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const busy = approving || invitationBusy || pairingBusy;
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
    <div className="settings-workspace">
      <h1>Settings</h1>
      <div className="settings-body">
        <div
          className="settings-tabs"
          ref={tabs}
          role="tablist"
          aria-label="Settings"
          onKeyDown={(event) => {
            const index = visiblePages.indexOf(page);
            const next =
              event.key === "ArrowRight" || event.key === "ArrowDown"
                ? (index + 1) % visiblePages.length
                : event.key === "ArrowLeft" || event.key === "ArrowUp"
                  ? (index - 1 + visiblePages.length) % visiblePages.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? visiblePages.length - 1
                      : null;
            if (next === null || busy) return;
            event.preventDefault();
            setPage(visiblePages[next]!);
            tabs.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
          }}
        >
          {visiblePages.map((name) => (
            <button
              key={name}
              role="tab"
              id={`${id}-${name}-tab`}
              aria-controls={`${id}-${name}-panel`}
              aria-selected={page === name}
              tabIndex={page === name ? 0 : -1}
              disabled={busy && page !== name}
              onClick={() => setPage(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="settings-panels">
          {visiblePages.map((name) => (
            <div
              key={name}
              role="tabpanel"
              id={`${id}-${name}-panel`}
              aria-labelledby={`${id}-${name}-tab`}
              hidden={page !== name}
              tabIndex={0}
              className="settings-panel"
              aria-busy={name !== "Appearance" && name !== "Playback" && !loaded}
            >
              {name === "Appearance" && <Appearance />}
              {name === "Playback" && (
                <PlaybackSettings
                  onError={(error) =>
                    void run(() => {
                      throw error;
                    })
                  }
                />
              )}
              {name === "Profiles" && (
                <ProfileSettings
                  api={api}
                  identity={identity}
                  profiles={profiles}
                  disabled={busy || !loaded}
                  passwordMinLength={passwordMinLength}
                  refresh={refresh}
                  onProfile={onProfile}
                  run={run}
                  mayLeave={mayLeave}
                  changeServer={changeServer}
                  signOut={signOut}
                />
              )}
              {name === "Libraries" && (
                <LibrarySettings
                  api={api}
                  identity={identity}
                  libraries={libraries}
                  profiles={profiles}
                  refresh={refresh}
                  run={run}
                  decisionVersion={decisionVersion}
                />
              )}
              {name === "Storage" && opened.current.has(name) && (
                <StorageSettings api={api} run={run} refreshLibraries={refresh} />
              )}
              {name === "Decisions" && opened.current.has(name) && (
                <DecisionSettings
                  api={api}
                  run={run}
                  onChanged={() => setDecisionVersion((value) => value + 1)}
                />
              )}
              {name === "Naming" && opened.current.has(name) && (
                <NamingSettings api={api} run={run} />
              )}
              {name === "Devices" && (
                <DeviceSettings
                  api={api}
                  identity={identity}
                  devices={devices}
                  refresh={refresh}
                  run={run}
                  approving={approving}
                  setApproving={setApproving}
                  setInvitationBusy={setInvitationBusy}
                  setPairingBusy={setPairingBusy}
                />
              )}
              {name === "Requests" && (
                <RequestPolicyAdministration api={api} identity={identity} run={run} />
              )}
              {name === "Server" && (
                <>
                  <ConnectionSettings api={api} publicUrl={publicUrl} run={run} />
                  <PlaybackCacheSettings api={api} run={run} />
                  <IntegrationSettings api={api} run={run} />
                </>
              )}
              {name === "About" && (
                <>
                  <section className="settings-section">
                    <h2>Foxytail</h2>
                    <p className="muted">Version {version}</p>
                  </section>
                  <Credits api={api} run={run} />
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
