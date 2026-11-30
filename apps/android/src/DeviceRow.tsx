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
  const { browser, version, os } = deviceClient(device.user_agent);
  const client = [browser, os].filter(Boolean).join(" on ");
  const name = !device.device && device.name === "Browser" && client ? client : device.name;
  const details: [string, string | null | undefined][] = [
    ["Browser", browser && [browser, version].filter(Boolean).join(" ")],
    ["Operating system", os],
    ["Account", device.username],
    ["Profile", device.profile_name],
    ["Access", device.administration ? "Administrator" : "Standard"],
    [
      "Connection",
      device.api_token
        ? "API token"
        : device.shared
          ? "Shared device"
          : device.device
            ? "Paired device"
            : "Browser",
    ],
    ["Signed in", device.created_at && dateTime(device.created_at)],
    ["Last active", device.current ? dateTime(device.last_seen) : null],
    ["Expires", device.api_token ? "Never" : dateTime(device.expires_at)],
    ["User agent", device.user_agent],
  ];
  return (
    <View style={styles.item}>
      <Text style={styles.text}>{name}</Text>
      <Text style={styles.muted}>
        {device.current
          ? "This device"
          : device.api_token && device.last_seen === device.created_at
            ? "Never used"
            : `Last active ${dateTime(device.last_seen)}`}
      </Text>
      <Text style={styles.muted}>
        {device.username}
        {device.profile_name !== device.username && ` · ${device.profile_name}`}
      </Text>
      {device.buffer_limited && <Text style={styles.text}>Playback keeps pausing to buffer</Text>}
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
              title={device.api_token ? "Revoke token" : "Revoke device"}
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
