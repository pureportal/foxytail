import { Text } from "./ThemedText";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { useBack } from "./useBack";
import { DeviceSettings } from "./DeviceSettings";
import { PinSettings } from "./PinSettings";
import { PairingAdministrationPanel } from "./PairingAdministration";
import { RequestPolicyAdministration } from "./RequestPolicy";
import { Appearance } from "./Appearance";
import { AppUpdateSettings } from "./AppUpdates";
import { AssistantSettings } from "./AssistantSettings";
import { SettingsApproval } from "./SettingsApproval";
import { AccountSettings } from "./AccountSettings";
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
};
type Page = keyof typeof titles;

const groups: { name: string; admin: boolean; pages: [Page, IconName][] }[] = [
  {
    name: "Personal",
    admin: false,
    pages: [
      ["account", "users"],
      ["appearance", "palette"],
      ["pin", "lock"],
    ],
  },
  {
    name: "Devices",
    admin: false,
    pages: [
      ["updates", "refresh"],
      ["devices", "devices"],
    ],
  },
  {
    name: "System",
    admin: true,
    pages: [
      ["pairing", "key"],
      ["quotas", "requests"],
      ["assistant", "sparkles"],
    ],
  },
];

function SettingsLink({ page, icon, open }: { page: Page; icon: IconName; open: () => void }) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titles[page]}
      onPress={open}
      onFocus={() => setFocused(true)}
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

function SettingsIndex({ admin, open }: { admin: boolean; open: (page: Page) => void }) {
  const { theme } = useTheme();
  const palette = usePalette();
  return (
    <ScrollView contentContainerStyle={{ gap: 20, paddingBottom: 24 }}>
      {groups
        .filter((group) => admin || !group.admin)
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
                <SettingsLink key={page} page={page} icon={icon} open={() => open(page)} />
              ))}
            </View>
          </View>
        ))}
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
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  approve: (secret: { pin: string } | { password: string }) => Promise<void>;
  expire: () => Promise<void>;
  savePin: (pin: string, password: string) => Promise<void>;
  updateAccount: (changes: { name?: string; unlock_minutes?: number }) => Promise<void>;
}) {
  const styles = useStyles();
  const [page, setPage] = useState<Page | null>(null);
  const back = useCallback(() => setPage(null), []);
  const approved = identity.settings_approved;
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
    <View style={{ flex: 1, minHeight: 0 }}>
      {approved && page !== null && (
        <View style={[styles.row, { marginTop: 4 }]}>
          <Button title="Settings" label="Back to settings" icon="back" action={back} />
        </View>
      )}
      <Text accessibilityRole="header" style={styles.heading}>
        {page === null || !approved ? "Settings" : titles[page]}
      </Text>
      {!approved ? (
        <SettingsApproval identity={identity} approve={approve} run={run} />
      ) : (
        <>
          {page === null && <SettingsIndex admin={identity.admin} open={setPage} />}
          {page === "account" && (
            <AccountSettings identity={identity} run={run} update={updateAccount} />
          )}
          {page === "appearance" && <Appearance />}
          {page === "updates" && <AppUpdateSettings />}
          {page === "devices" && <DeviceSettings api={api} admin={identity.admin} run={run} />}
          {page === "pin" && <PinSettings run={run} save={savePin} hasPin={identity.pin} />}
          {page === "pairing" && identity.admin && (
            <PairingAdministrationPanel api={api} run={run} />
          )}
          {page === "assistant" && identity.admin && <AssistantSettings api={api} run={run} />}
          {page === "quotas" && identity.admin && (
            <RequestPolicyAdministration api={api} identity={identity} run={run} />
          )}
        </>
      )}
    </View>
  );
}
