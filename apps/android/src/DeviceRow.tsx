import { View } from "react-native";
import type { Device } from "@foxytail/contracts";
import { deviceClient } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import { Disclosure } from "./Disclosure";
import { Text } from "./ThemedText";

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function DeviceRow({
  device,
  busy,
  revoke,
  editViewers,
  openSettings,
}: {
  device: Device;
  busy: boolean;
  revoke: () => void;
  editViewers?: () => void;
  openSettings?: () => void;
}) {
  const styles = useStyles();
  const { browser, version, os } = deviceClient(device.userAgent);
  const client = [browser, os].filter(Boolean).join(" on ");
  const name = !device.device && device.name === "Browser" && client ? client : device.name;
  const details: [string, string | null | undefined][] = [
    ["Browser", browser && [browser, version].filter(Boolean).join(" ")],
    ["Operating system", os],
    ["Profile", device.profileName],
    ["Access", device.administration ? "Administrator" : "Standard"],
    [
      "Connection",
      device.apiToken
        ? "API token"
        : device.shared
          ? "Shared device"
          : device.device
            ? "Paired device"
            : "Browser",
    ],
    ["Signed in", device.createdAt && dateTime(device.createdAt)],
    ["Last active", device.current ? dateTime(device.lastSeen) : null],
    ["Expires", device.apiToken ? "Never" : dateTime(device.expiresAt)],
    ["User agent", device.userAgent],
  ];
  return (
    <View style={styles.item}>
      <Text style={styles.text}>{name}</Text>
      <Text style={styles.muted}>
        {device.current
          ? "This device"
          : device.apiToken && device.lastSeen === device.createdAt
            ? "Never used"
            : `Last active ${dateTime(device.lastSeen)}`}
      </Text>
      <Text style={styles.muted}>{device.profileName}</Text>
      {device.bufferLimited && <Text style={styles.text}>Playback keeps pausing to buffer</Text>}
      <Disclosure
        label={`Details for ${name}`}
        summary={<Text style={[styles.text, { flex: 1 }]}>Details</Text>}
      >
        {details
          .filter((detail): detail is [string, string] => Boolean(detail[1]))
          .map(([label, value]) => (
            <Text key={label} style={styles.text}>
              {label}: {value}
            </Text>
          ))}
      </Disclosure>
      {(editViewers || openSettings || !device.current) && (
        <View style={styles.row}>
          {openSettings && (
            <Button
              title="Settings"
              label={`Settings for ${name}`}
              disabled={busy}
              action={openSettings}
            />
          )}
          {editViewers && (
            <Button
              title="Viewers"
              label={`Viewers on ${name}`}
              disabled={busy}
              action={editViewers}
            />
          )}
          {!device.current && (
            <Button
              destructive
              title={device.apiToken ? "Revoke token" : "Revoke device"}
              label={`Revoke ${name}`}
              disabled={busy}
              action={revoke}
            />
          )}
        </View>
      )}
    </View>
  );
}
