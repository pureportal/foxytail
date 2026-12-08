import { Text } from "./ThemedText";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { Button, Check, pageScroll, useStyles } from "./controls";
import { useBack } from "./useBack";
import { DeviceSettings } from "./DeviceSettings";
import { PinSettings } from "./PinSettings";
import { PairingAdministrationPanel } from "./PairingAdministration";
import { RequestPolicyAdministration } from "./RequestPolicy";
import { Appearance } from "./Appearance";
import { AssistantSettings } from "./AssistantSettings";
import { SettingsApproval } from "./SettingsApproval";
import { AccountSettings } from "./AccountSettings";
import { DownloaderSettings } from "./settings/DownloaderSettings";
import { IndexerSettings } from "./settings/IndexerSettings";
import { QualitySettings } from "./settings/QualitySettings";
import { NamingSettings } from "./settings/NamingSettings";
import { LibrarySettings } from "./settings/library/Libraries";
import { StorageSettings } from "./settings/library/Storage";
import { MetadataSettings } from "./settings/library/Metadata";
import { UserSettings } from "./settings/Users";
import { ServerSettings } from "./settings/Server";
import { MimoriiSettings } from "./settings/Mimorii";
import { PlanSettings } from "./settings/Plan";
import { distribution } from "./distribution";
import { ActivitySettings } from "./settings/Activity";
import { PlaybackSettings } from "./settings/Playback";
import { AmbientSettings } from "./settings/ambient/AmbientSettings";
import { AdvancedSettingsProvider, useAdvancedPreference } from "./settings/advanced";
import { Icon, type IconName } from "./Icon";
import { usePalette } from "./palette";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

const titles = {
  account: "Account",
  updates: "App updates",
  appearance: "Appearance",
  devices: "Devices",
  pin: "PIN",
  pairing: "Device pairing",
  quotas: "Request policy",
  assistant: "AI",
  downloader: "Downloader",
  indexers: "Indexers",
  quality: "Quality",
  naming: "Naming",
  libraries: "Libraries",
  storage: "Storage",
  metadata: "Metadata",
  playback: "Playback",
  ambient: "Ambient light",
  users: "Users",
  server: "Server",
  youtube: "YouTube",
  activity: "Activity",
  monitoring: "Monitoring",
  plan: "Plan",
};
export type SettingsPage = keyof typeof titles;
type Page = SettingsPage;

const groups: { name: string; admin: boolean; pages: [Page, IconName][] }[] = [
  {
    name: "Personal",
    admin: false,
    pages: [
      ["account", "users"],
      ["appearance", "palette"],
      ["playback", "play"],
      ["pin", "lock"],
      ["plan", "sparkles"],
    ],
  },
  {
    name: "Library",
    admin: true,
    pages: [
      ["libraries", "collections"],
      ["storage", "server"],
      ["metadata", "info"],
    ],
  },
  {
    name: "Downloads",
    admin: true,
    pages: [
      ["downloader", "download"],
      ["indexers", "search"],
      ["quotas", "requests"],
      ["quality", "filter"],
      ["naming", "text"],
    ],
  },
  {
    name: "Devices",
    admin: false,
    pages: [
      ...(distribution.appUpdates ? [["updates", "refresh"] satisfies [Page, IconName]] : []),
      ["devices", "devices"],
      ...(Platform.isTV ? [["ambient", "lightbulb"] satisfies [Page, IconName]] : []),
    ],
  },
  {
    name: "System",
    admin: true,
    pages: [
      ["users", "users"],
      ["pairing", "key"],
      ["server", "server"],
      ["assistant", "sparkles"],
      ...(distribution.youtube ? [["youtube", "youtube"] satisfies [Page, IconName]] : []),
      ["activity", "history"],
      ["monitoring", "heart"],
    ],
  },
];

function SettingsLink({
  page,
  icon,
  open,
  preferredFocus = false,
  onFocused,
}: {
  page: Page;
  icon: IconName;
  open: () => void;
  preferredFocus?: boolean;
  onFocused?: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titles[page]}
      hasTVPreferredFocus={Platform.isTV && preferredFocus}
      onPress={open}
      onFocus={() => {
        setFocused(true);
        onFocused?.();
      }}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 52,
        paddingHorizontal: 14,
        borderRadius: themeMetrics(theme).radius,
        backgroundColor: focused || pressed ? palette.surfaceHover : "transparent",
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineOffset: -2,
      })}
    >
      <Icon name={icon} size={20} color={palette.accent} />
      <Text style={[textStyles.label, { flex: 1, color: palette.text }]}>{titles[page]}</Text>
      <Icon name="chevronRight" size={16} color={palette.muted} />
    </Pressable>
  );
}

const devicePages = new Set<Page>(["playback", "updates", "ambient"]);
const advancedPages = new Set<Page>(["naming", "pairing"]);

function SettingsIndex({
  admin,
  shared,
  advanced,
  changeAdvanced,
  open,
  returnTo,
  returned,
}: {
  admin: boolean;
  shared: boolean;
  advanced: boolean;
  changeAdvanced: (advanced: boolean) => void;
  open: (page: Page) => void;
  returnTo: Page | null;
  returned: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  return (
    <ScrollView
      {...pageScroll}
      contentContainerStyle={[pageScroll.contentContainerStyle, { gap: 20 }]}
    >
      {groups
        .filter((group) => admin || !group.admin)
        .map((group) => ({
          ...group,
          pages: group.pages.filter(
            ([page]) =>
              (!shared || devicePages.has(page)) && (advanced || !advancedPages.has(page)),
          ),
        }))
        .filter((group) => group.pages.length > 0)
        .map((group) => (
          <View key={group.name} style={{ gap: 8 }}>
            <Text
              accessibilityRole="header"
              style={{
                paddingHorizontal: 12,
                color: palette.muted,
                fontSize: 12,
                fontWeight: "700",
                letterSpacing: 1,
                textTransform: "uppercase",
              }}
            >
              {group.name}
            </Text>
            <View
              style={{
                padding: 4,
                gap: 2,
                maxWidth: 720,
                borderRadius: themeMetrics(theme).panelRadius,
                borderWidth: 1,
                borderColor: palette.hairline,
                backgroundColor: palette.surface,
              }}
            >
              {group.pages.map(([page, icon]) => (
                <SettingsLink
                  key={page}
                  page={page}
                  icon={icon}
                  open={() => open(page)}
                  preferredFocus={page === returnTo}
                  onFocused={page === returnTo ? returned : undefined}
                />
              ))}
            </View>
          </View>
        ))}
      {admin && (
        <View style={{ maxWidth: 720 }}>
          <Check label="Advanced settings" value={advanced} change={changeAdvanced} />
        </View>
      )}
    </ScrollView>
  );
}

export function Settings({
  api,
  identity,
  run,
  approve,
  expire,
  savePin,
  updateAccount,
  initialPage = null,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  approve: (secret: { pin: string } | { password: string }) => Promise<void>;
  expire: () => Promise<void>;
  savePin: (pin: string, password: string) => Promise<void>;
  updateAccount: (changes: { name?: string; unlock_minutes?: number }) => Promise<void>;
  initialPage?: Page | null;
}) {
  const styles = useStyles();
  const [page, setPage] = useState<Page | null>(initialPage);
  const [opened, setOpened] = useState<Page | null>(null);
  const [advanced, setAdvanced] = useAdvancedPreference(run);
  const back = useCallback(() => setPage(null), []);
  const open = (next: Page) => {
    setOpened(next);
    setPage(next);
  };
  const approved = identity.shared
    ? identity.device_settings === "open"
    : identity.settings_approved;
  useBack(back, approved && page !== null);
  useEffect(() => {
    if (!identity.settings_until) return;
    const timer = setTimeout(
      () => void run(expire),
      Math.max(0, Date.parse(identity.settings_until) - Date.parse(identity.server_time)),
    );
    return () => clearTimeout(timer);
  }, [identity.settings_until, identity.server_time, expire, run]);
  return (
    <AdvancedSettingsProvider value={advanced}>
      <View style={{ flex: 1, minHeight: 0 }}>
        {approved && page !== null && (
          <View style={[styles.row, { marginTop: 4 }]}>
            <Button
              preferredFocus
              title="Settings"
              label="Back to settings"
              icon="back"
              action={back}
            />
          </View>
        )}
        <Text accessibilityRole="header" style={styles.heading}>
          {page === null || !approved ? "Settings" : titles[page]}
        </Text>
        {!approved ? (
          <SettingsApproval identity={identity} approve={approve} run={run} />
        ) : (
          <>
            {page === null && (
              <SettingsIndex
                admin={identity.admin}
                shared={identity.shared}
                advanced={advanced}
                changeAdvanced={setAdvanced}
                open={open}
                returnTo={opened}
                returned={() => setOpened(null)}
              />
            )}
            {page === "account" && (
              <AccountSettings api={api} identity={identity} run={run} update={updateAccount} />
            )}
            {page === "appearance" && <Appearance />}
            {page === "playback" && <PlaybackSettings api={api} run={run} />}
            {page === "ambient" && <AmbientSettings run={run} />}
            {page === "users" && identity.admin && (
              <UserSettings api={api} identity={identity} run={run} />
            )}
            {page === "server" && identity.admin && <ServerSettings api={api} run={run} />}
            {page === "youtube" && identity.admin && distribution.youtube && (
              <distribution.youtube.YoutubeSettings api={api} run={run} />
            )}
            {page === "plan" && <PlanSettings api={api} admin={identity.admin} />}
            {page === "activity" && identity.admin && <ActivitySettings api={api} run={run} />}
            {page === "monitoring" && identity.admin && <MimoriiSettings api={api} run={run} />}
            {page === "updates" && distribution.appUpdates && (
              <distribution.appUpdates.AppUpdateSettings />
            )}
            {page === "devices" && <DeviceSettings api={api} admin={identity.admin} run={run} />}
            {page === "pin" && <PinSettings run={run} save={savePin} hasPin={identity.pin} />}
            {page === "pairing" && identity.admin && (
              <PairingAdministrationPanel api={api} run={run} />
            )}
            {page === "assistant" && identity.admin && <AssistantSettings api={api} run={run} />}
            {page === "quotas" && identity.admin && (
              <RequestPolicyAdministration api={api} identity={identity} run={run} />
            )}
            {page === "downloader" && identity.admin && <DownloaderSettings api={api} run={run} />}
            {page === "indexers" && identity.admin && <IndexerSettings api={api} run={run} />}
            {page === "quality" && identity.admin && (
              <QualitySettings api={api} restricted={identity.unlocked} run={run} />
            )}
            {page === "naming" && identity.admin && <NamingSettings api={api} run={run} />}
            {page === "libraries" && identity.admin && <LibrarySettings api={api} run={run} />}
            {page === "storage" && identity.admin && <StorageSettings api={api} run={run} />}
            {page === "metadata" && identity.admin && <MetadataSettings api={api} run={run} />}
          </>
        )}
      </View>
    </AdvancedSettingsProvider>
  );
}
