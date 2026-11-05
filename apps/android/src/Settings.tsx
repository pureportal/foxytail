import { Text } from "./ThemedText";
import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { useBack } from "./useBack";
import { ProfileSettings } from "./ProfileSettings";
import { DeviceSettings } from "./DeviceSettings";
import { PinSettings } from "./PinSettings";
import { PairingAdministrationPanel } from "./PairingAdministration";
import { RequestPolicyAdministration } from "./RequestPolicy";
import { Appearance } from "./Appearance";
import { AppUpdateSettings } from "./AppUpdates";

const titles = {
  updates: "App updates",
  appearance: "Appearance",
  profiles: "Profiles",
  devices: "Devices",
  pin: "Protected libraries",
  pairing: "Device pairing",
  quotas: "Request policy",
};
type Page = keyof typeof titles;

export function Settings({
  api,
  identity,
  run,
  activateProfile,
  savePin,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  activateProfile: (id: string) => Promise<void>;
  savePin: (pin: string, password: string) => Promise<void>;
}) {
  const styles = useStyles();
  const [page, setPage] = useState<Page | null>(null);
  const back = useCallback(() => setPage(null), []);
  useBack(back, page !== null);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Text accessibilityRole="header" style={styles.heading}>
        {page === null ? "Settings" : titles[page]}
      </Text>
      {page !== null && <Button title="Back to settings" action={back} />}
      {page === null && (
        <ScrollView contentContainerStyle={styles.form}>
          <Button title="Appearance" action={() => setPage("appearance")} />
          <Button title="App updates" action={() => setPage("updates")} />
          <Button title="Profiles" action={() => setPage("profiles")} />
          <Button title="Devices" action={() => setPage("devices")} />
          {identity.adult && <Button title="Protected libraries" action={() => setPage("pin")} />}
          {identity.admin && <Button title="Device pairing" action={() => setPage("pairing")} />}
          {identity.admin && <Button title="Request policy" action={() => setPage("quotas")} />}
        </ScrollView>
      )}
      {page === "profiles" && (
        <ProfileSettings api={api} identity={identity} run={run} activate={activateProfile} />
      )}
      {page === "appearance" && <Appearance />}
      {page === "updates" && <AppUpdateSettings />}
      {page === "devices" && <DeviceSettings api={api} admin={identity.admin} run={run} />}
      {page === "pin" && identity.adult && <PinSettings run={run} save={savePin} />}
      {page === "pairing" && identity.admin && <PairingAdministrationPanel api={api} run={run} />}
      {page === "quotas" && identity.admin && (
        <RequestPolicyAdministration api={api} identity={identity} run={run} />
      )}
    </View>
  );
}
