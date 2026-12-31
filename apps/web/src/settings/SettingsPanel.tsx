import { lazy, Suspense } from "react";
import { SignInSettingsPanel } from "@pureportal/auth-react";
import type { Api } from "@foxytail/sdk";
import type { Device, Identity, Library, components } from "@foxytail/contracts";
import { version } from "../../package.json";
import { isWindows } from "../native";
import { CHECK_WINDOWS_UPDATES } from "../WindowsUpdates";
import { Credits } from "../Credits";
import { RequestPolicyAdministration } from "../RequestPolicy";
import { PageSpinner } from "../Spinner";
import { Appearance } from "../theme/Appearance";
import { privacyDetails } from "../auth/AuthKit";
import { AccountSettings } from "./Account";
import { AccountPanel } from "./AccountPanel";
import { AccessTokenSettings, ConnectAgentSettings, WebhookSettings } from "./AgentSettings";
import { ConnectedApps } from "./ConnectedApps";
import { ActivitySettings } from "./Activity";
import { AmbientSettings } from "./ambient/AmbientSettings";
import { AssistantSettings } from "./Assistant";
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
import { DownloadSettings } from "./DownloadSettings";
import { StorageSettings } from "./Storage";
import { SignInProviders } from "./SignInProviders";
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
      return <MetadataSettings api={api} run={run} />;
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
        <div className="settings-list">
          <AccountPanel>
            <SignInSettingsPanel embedded privacyDetails={privacyDetails} />
          </AccountPanel>
          <SignInProviders api={api} run={run} />
        </div>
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
          <Suspense fallback={<PageSpinner label="Loading YouTube settings" />}>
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
      return <PlanSettings api={api} admin={identity.admin} visible={visible} run={run} />;
    case "About":
      return (
        <div className="settings-list">
          <div className="setting-rows">
            <div className="setting-row">
              <div className="setting-row-text">
                <strong>Foxytail</strong>
                <span>Version {version}</span>
              </div>
              {isWindows() ? (
                <div className="setting-row-control">
                  <button onClick={() => window.dispatchEvent(new Event(CHECK_WINDOWS_UPDATES))}>
                    Check for app updates
                  </button>
                </div>
              ) : (
                <a href="/THIRD_PARTY_NOTICES.md" target="_blank" rel="noreferrer">
                  Third-party notices
                </a>
              )}
            </div>
          </div>
          <Credits api={api} run={run} />
        </div>
      );
  }
}
