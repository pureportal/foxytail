import type { Api } from "@foxytail/sdk";
import type { Device, Identity, Library, Profile } from "@foxytail/contracts";
import { version } from "../../package.json";
import { isWindows } from "../native";
import { CHECK_WINDOWS_UPDATES } from "../WindowsUpdates";
import { Credits } from "../Credits";
import { RequestPolicyAdministration } from "../RequestPolicy";
import { Appearance } from "../theme/Appearance";
import { Advanced } from "./advanced";
import { ConnectionSettings } from "./Connection";
import { DecisionSettings } from "./Decisions";
import { DeviceSettings } from "./Devices";
import { IndexerSettings } from "./Indexers";
import { LibrarySettings } from "./Libraries";
import { MetadataSettings } from "./Metadata";
import { MimoriiSettings } from "./Mimorii";
import { NamingSettings } from "./Naming";
import { PlaybackSettings } from "./Playback";
import { PlaybackCacheSettings } from "./PlaybackCache";
import { ProfileSettings } from "./Profiles";
import { DownloaderSettings } from "./Downloaders";
import { StorageSettings } from "./Storage";
import { UserSettings } from "./Users";
import type { SettingsPageName } from "./pages";

export function SettingsPanel({
  page,
  api,
  identity,
  run,
  mayLeave,
  onProfile,
  changeServer,
  signOut,
  devices,
  libraries,
  profiles,
  publicUrl,
  passwordMinLength,
  loaded,
  refresh,
  onBusy,
}: {
  page: SettingsPageName;
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  onProfile: (identity: Identity) => void;
  changeServer: () => void;
  signOut: () => void;
  devices: Device[];
  libraries: Library[];
  profiles: Profile[];
  publicUrl: string;
  passwordMinLength: number | null;
  loaded: boolean;
  refresh: () => Promise<void>;
  onBusy: (busy: boolean) => void;
}) {
  switch (page) {
    case "Profiles":
      return (
        <ProfileSettings
          api={api}
          identity={identity}
          profiles={profiles}
          disabled={!loaded}
          refresh={refresh}
          onProfile={onProfile}
          run={run}
          mayLeave={mayLeave}
          changeServer={changeServer}
          signOut={signOut}
        />
      );
    case "Appearance":
      return <Appearance />;
    case "Playback":
      return (
        <PlaybackSettings
          onError={(error) =>
            void run(() => {
              throw error;
            })
          }
        />
      );
    case "Libraries":
      return (
        <LibrarySettings
          api={api}
          identity={identity}
          libraries={libraries}
          refresh={refresh}
          run={run}
        />
      );
    case "Storage":
      return <StorageSettings api={api} run={run} refreshLibraries={refresh} />;
    case "Metadata":
      return <MetadataSettings api={api} run={run} />;
    case "Downloaders":
      return <DownloaderSettings api={api} run={run} />;
    case "Indexers":
      return <IndexerSettings api={api} run={run} />;
    case "Requests":
      return <RequestPolicyAdministration api={api} identity={identity} run={run} />;
    case "Decisions":
      return <DecisionSettings api={api} run={run} />;
    case "Naming":
      return <NamingSettings api={api} run={run} />;
    case "Users":
      return (
        <UserSettings
          api={api}
          identity={identity}
          libraries={libraries}
          passwordMinLength={passwordMinLength}
          run={run}
        />
      );
    case "Devices":
      return (
        <DeviceSettings
          api={api}
          identity={identity}
          devices={devices}
          refresh={refresh}
          run={run}
          onBusy={onBusy}
        />
      );
    case "Server":
      return (
        <>
          <ConnectionSettings api={api} publicUrl={publicUrl} run={run} />
          <Advanced>
            <PlaybackCacheSettings api={api} run={run} />
          </Advanced>
        </>
      );
    case "Monitoring":
      return <MimoriiSettings api={api} />;
    case "About":
      return (
        <>
          <section className="settings-section">
            <h2>Foxytail</h2>
            <p className="muted">Version {version}</p>
            {isWindows() && (
              <button onClick={() => window.dispatchEvent(new Event(CHECK_WINDOWS_UPDATES))}>
                Check for app updates
              </button>
            )}
          </section>
          <Credits api={api} run={run} />
        </>
      );
  }
}
