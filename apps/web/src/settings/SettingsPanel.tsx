import { SignInSettingsPanel } from "@pureportal/auth-react";
import type { Api } from "@foxytail/sdk";
import type { Device, Identity, Library, components } from "@foxytail/contracts";
import { version } from "../../package.json";
import { isWindows } from "../native";
import { CHECK_WINDOWS_UPDATES } from "../WindowsUpdates";
import { Credits } from "../Credits";
import { RequestPolicyAdministration } from "../RequestPolicy";
import { Appearance } from "../theme/Appearance";
import { AuthKit, privacyDetails } from "../auth/AuthKit";
import { AccountSettings } from "./Account";
import { AccessTokenSettings, ConnectAgentSettings, WebhookSettings } from "./AgentSettings";
import { ConnectedApps } from "./ConnectedApps";
import { ActivitySettings } from "./Activity";
import { AmbientSettings } from "./ambient/AmbientSettings";
import { AssistantSettings } from "./Assistant";
import { lazy, Suspense } from "react";
import { Advanced } from "./advanced";
import { ConnectionSettings } from "./Connection";
import { QualitySettings } from "./Quality";
import { DeviceSettings } from "./Devices";
import { IndexerSettings } from "./Indexers";
import { LibrarySettings } from "./Libraries";
import { MetadataSettings } from "./Metadata";
import { MimoriiSettings } from "./Mimorii";
import { NamingSettings } from "./Naming";
import { NotificationSettings } from "./Notifications";
import { PlaybackSettings } from "./Playback";
import { PlanSettings } from "./Plan";
import { PlaybackCacheSettings } from "./PlaybackCache";
import { ArtworkRefreshSettings } from "./ArtworkRefresh";
import { DownloadSettings } from "./DownloadSettings";
import { StorageSettings } from "./Storage";
import { UserSettings } from "./Users";
import type { SettingsPageName } from "./pages";

const YoutubeSettings =
  import.meta.env.FOXYTAIL_CHANNEL === "web"
    ? lazy(() => import("./YouTube").then(({ YoutubeSettings }) => ({ default: YoutubeSettings })))
    : null;

export function SettingsPanel({
  page,
  visible,
  api,
  identity,
  run,
  onIdentity,
  changeServer,
  signOut,
  devices,
  libraries,
  accounts,
  publicUrl,
  refresh,
  onBusy,
}: {
  page: SettingsPageName;
  visible: boolean;
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  onIdentity: (identity: Identity) => void;
  changeServer: () => void;
  signOut: () => void;
  devices: Device[];
  libraries: Library[];
  accounts: components["schemas"]["Account"][];
  publicUrl: string;
  refresh: () => Promise<void>;
  onBusy: (busy: boolean) => void;
}) {
  switch (page) {
    case "Account":
      return (
        <AccountSettings
          api={api}
          identity={identity}
          onIdentity={onIdentity}
          run={run}
          changeServer={changeServer}
          signOut={signOut}
        />
      );
    case "Appearance":
      return <Appearance />;
    case "Playback":
      return (
        <PlaybackSettings
          api={api}
          onError={(error) =>
            void run(() => {
              throw error;
            })
          }
        />
      );
    case "Notifications":
      return <NotificationSettings api={api} identity={identity} run={run} />;
    case "Ambient light":
      return <AmbientSettings run={run} />;
    case "Libraries":
      return <LibrarySettings api={api} libraries={libraries} refresh={refresh} run={run} />;
    case "Storage":
      return <StorageSettings api={api} run={run} refreshLibraries={refresh} />;
    case "Metadata":
      return (
        <>
          <MetadataSettings api={api} run={run} />
          <ArtworkRefreshSettings api={api} run={run} />
        </>
      );
    case "Downloader":
      return <DownloadSettings api={api} run={run} />;
    case "Indexers":
      return <IndexerSettings api={api} run={run} />;
    case "Requests":
      return <RequestPolicyAdministration api={api} identity={identity} run={run} />;
    case "Quality":
      return <QualitySettings api={api} restricted={identity.unlocked} run={run} />;
    case "Naming":
      return <NamingSettings api={api} run={run} />;
    case "Users":
      return (
        <UserSettings
          api={api}
          identity={identity}
          accounts={accounts}
          refresh={refresh}
          run={run}
        />
      );
    case "Sign-in":
      return (
        <AuthKit locale="en">
          <section className="settings-section">
            <h2 className="settings-page-title">Sign-in</h2>
            <SignInSettingsPanel embedded privacyDetails={privacyDetails} />
          </section>
        </AuthKit>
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
    case "AI":
      return <AssistantSettings api={api} run={run} />;
    case "YouTube":
      return (
        YoutubeSettings && (
          <Suspense fallback={null}>
            <YoutubeSettings api={api} run={run} />
          </Suspense>
        )
      );
    case "Activity":
      return <ActivitySettings api={api} accounts={accounts} visible={visible} />;
    case "Monitoring":
      return <MimoriiSettings api={api} />;
    case "Connect an agent":
      return <ConnectAgentSettings />;
    case "Connected apps":
      return <ConnectedApps api={api} run={run} />;
    case "Access tokens":
      return <AccessTokenSettings api={api} />;
    case "Webhooks":
      return <WebhookSettings api={api} />;
    case "Plan":
      return <PlanSettings api={api} admin={identity.admin} visible={visible} />;
    case "About":
      return (
        <>
          <section className="settings-section">
            <h2>Foxytail</h2>
            <p className="muted">Version {version}</p>
            {!isWindows() && (
              <a href="/THIRD_PARTY_NOTICES.md" target="_blank" rel="noreferrer">
                Third-party notices
              </a>
            )}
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
