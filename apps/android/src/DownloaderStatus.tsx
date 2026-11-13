import { View } from "react-native";
import type { components } from "@foxytail/contracts";
import { Text } from "./ThemedText";
import { Button, useStyles } from "./controls";

type Settings = components["schemas"]["DownloaderSettings"];

const states: Record<Settings["state"], string> = {
  unconfigured: "Downloader not set up",
  connecting: "Connecting",
  ready: "Connected",
  failed: "Connection failed",
};

const vpnNames: Record<Settings["vpn"], string | null> = {
  none: null,
  nordvpn: "NordVPN",
  wireguard: "WireGuard",
};

export function DownloaderStatus({
  settings,
  speed,
  busy,
  reconnect,
}: {
  settings: Settings;
  speed: string | null;
  busy: boolean;
  reconnect: () => void;
}) {
  const styles = useStyles();
  const vpn = vpnNames[settings.vpn];
  return (
    <View accessibilityLiveRegion="polite" style={styles.item}>
      <Text style={styles.text}>
        {[
          states[settings.state],
          vpn && (settings.public_address ? `${vpn} ${settings.public_address}` : vpn),
          speed,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      {settings.message && (
        <Text style={settings.state === "failed" ? styles.error : styles.muted}>
          {settings.message}
        </Text>
      )}
      {settings.state === "failed" && (
        <Button title="Reconnect" disabled={busy} action={reconnect} />
      )}
    </View>
  );
}
