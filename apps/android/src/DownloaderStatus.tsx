import { View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { components } from "@foxytail/contracts";
import { Text } from "./ThemedText";
import { Button } from "./controls";
import { usePalette } from "./palette";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";
import { Pulse } from "./requests/RequestProgress";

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

function StatusChip({ children }: { children: string }) {
  const palette = usePalette();
  return (
    <Text
      style={[
        textStyles.small,
        {
          color: palette.text,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
          paddingHorizontal: 10,
          paddingVertical: 2,
          borderRadius: 999,
          backgroundColor: palette.hairline,
        },
      ]}
    >
      {children}
    </Text>
  );
}

export function DownloaderStatus({
  settings,
  speed,
  remaining,
  busy,
  reconnect,
}: {
  settings: Settings;
  speed: string | null;
  remaining: string | null;
  busy: boolean;
  reconnect: () => void;
}) {
  const palette = usePalette();
  const { theme } = useTheme();
  const vpn = vpnNames[settings.vpn];
  const failed = settings.state === "failed";
  const color =
    settings.state === "ready"
      ? palette.success
      : settings.state === "connecting"
        ? palette.warning
        : failed
          ? palette.danger
          : palette.muted;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        gap: 8,
        padding: themeMetrics(theme).padding,
        marginVertical: 6,
        borderRadius: themeMetrics(theme).panelRadius,
        borderWidth: 1,
        borderColor: failed ? `${palette.danger}88` : palette.hairline,
        backgroundColor: failed ? `${palette.danger}12` : palette.surface,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pulse color={color} active={settings.state === "connecting"} />
          <Text style={[textStyles.label, { color: palette.text }]}>{states[settings.state]}</Text>
        </View>
        {vpn && (
          <StatusChip>
            {settings.public_address ? `${vpn} · ${settings.public_address}` : vpn}
          </StatusChip>
        )}
        {speed && <StatusChip>{`↓ ${speed}`}</StatusChip>}
        {remaining && <StatusChip>{`${remaining} left`}</StatusChip>}
      </View>
      {settings.message && (
        <Text style={[textStyles.small, { color: failed ? palette.danger : palette.muted }]}>
          {settings.message}
        </Text>
      )}
      {failed && (
        <View style={{ flexDirection: "row" }}>
          <Button title="Reconnect" disabled={busy} action={reconnect} />
        </View>
      )}
    </View>
  );
}
