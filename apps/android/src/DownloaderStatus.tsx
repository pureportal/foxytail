import { ScrollView, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { components } from "@foxytail/contracts";
import { Text } from "./ThemedText";
import { Button, useStyles } from "./controls";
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

const chipPadding = 2;
const chipHeight = textStyles.small.lineHeight + chipPadding * 2;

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
          paddingVertical: chipPadding,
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
  const styles = useStyles();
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
        paddingVertical: 8,
        paddingHorizontal: themeMetrics(theme).padding,
        marginVertical: 6,
        borderRadius: themeMetrics(theme).panelRadius,
        borderWidth: 1,
        borderColor: failed ? `${palette.danger}88` : palette.hairline,
        backgroundColor: failed ? `${palette.danger}12` : palette.surface,
      }}
    >
      <View style={[styles.actions, { gap: 8, flexWrap: "nowrap" }]}>
        <Pulse color={color} active={settings.state === "connecting"} />
        <Text numberOfLines={1} style={[textStyles.label, { flex: 1, color: palette.text }]}>
          {states[settings.state]}
        </Text>
        {failed && <Button title="Reconnect" disabled={busy} action={reconnect} />}
      </View>
      <View style={{ minHeight: chipHeight }}>
        {settings.message ? (
          <Text style={[textStyles.small, { color: failed ? palette.danger : palette.muted }]}>
            {settings.message}
          </Text>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 10 }}
          >
            {vpn && (
              <StatusChip>
                {settings.publicAddress ? `${vpn} · ${settings.publicAddress}` : vpn}
              </StatusChip>
            )}
            {speed && <StatusChip>{`↓ ${speed}`}</StatusChip>}
            {remaining && <StatusChip>{`${remaining} left`}</StatusChip>}
          </ScrollView>
        )}
      </View>
    </View>
  );
}
