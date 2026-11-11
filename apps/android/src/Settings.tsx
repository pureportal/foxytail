import { Text } from "./ThemedText";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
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

const titles = {
  updates: "App updates",
  appearance: "Appearance",
  devices: "Devices",
  pin: "PIN",
  pairing: "Device pairing",
  quotas: "Request policy",
  assistant: "AI",
};
type Page = keyof typeof titles;

export function Settings({
  api,
  identity,
  run,
  approve,
  expire,
  savePin,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  approve: (secret: { pin: string } | { password: string }) => Promise<void>;
  expire: () => Promise<void>;
  savePin: (pin: string, password: string) => Promise<void>;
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
      <Text accessibilityRole="header" style={styles.heading}>
        {page === null || !approved ? "Settings" : titles[page]}
      </Text>
      {!approved ? (
        <SettingsApproval identity={identity} approve={approve} run={run} />
      ) : (
        <>
          {page !== null && <Button title="Back to settings" action={back} />}
          {page === null && (
            <ScrollView contentContainerStyle={styles.form}>
              <Button title="Appearance" action={() => setPage("appearance")} />
              <Button title="App updates" action={() => setPage("updates")} />
              <Button title="PIN" action={() => setPage("pin")} />
              <Button title="Devices" action={() => setPage("devices")} />
              {identity.admin && (
                <Button title="Device pairing" action={() => setPage("pairing")} />
              )}
              {identity.admin && <Button title="Request policy" action={() => setPage("quotas")} />}
              {identity.admin && <Button title="AI" action={() => setPage("assistant")} />}
            </ScrollView>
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
