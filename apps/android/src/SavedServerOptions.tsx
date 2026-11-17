import { useState } from "react";
import { View } from "react-native";
import type { SavedServer } from "@foxytail/sdk";
import { Button, Field, useStyles } from "./controls";
import { ThemedModal } from "./ThemedModal";

export function SavedServerOptions({
  server,
  busy,
  close,
  connect,
  forget,
  rename,
  run,
}: {
  server: SavedServer;
  busy: boolean;
  close: () => void;
  connect: (origin: string, expected: string) => void;
  forget: (server: SavedServer) => void;
  rename: (server: SavedServer, name: string) => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [editing, setEditing] = useState<"name" | "address" | null>(null);
  const [name, setName] = useState(server.name);
  const [address, setAddress] = useState(server.origin);
  return (
    <ThemedModal title={server.name} close={close}>
      {editing === "name" ? (
        <View style={styles.form}>
          <Field
            label="Server name"
            value={name}
            onChangeText={setName}
            maxLength={200}
            editable={!busy}
            autoFocus
          />
          <View style={styles.row}>
            <Button
              primary
              title="Save name"
              disabled={busy || !name.trim()}
              action={() =>
                void run(async () => {
                  await rename(server, name);
                  close();
                })
              }
            />
            <Button title="Cancel" disabled={busy} action={close} />
          </View>
        </View>
      ) : editing === "address" ? (
        <View style={styles.form}>
          <Field
            label="New server URL"
            value={address}
            onChangeText={setAddress}
            autoCapitalize="none"
            keyboardType="url"
            editable={!busy}
            autoFocus
          />
          <View style={styles.row}>
            <Button
              primary
              title="Connect at new address"
              disabled={busy || !address.trim()}
              action={() => {
                close();
                connect(address.trim(), server.server_id);
              }}
            />
            <Button title="Cancel" disabled={busy} action={close} />
          </View>
        </View>
      ) : (
        <View style={{ gap: 4 }}>
          <Button title="Rename" disabled={busy} action={() => setEditing("name")} />
          <Button title="Change address" disabled={busy} action={() => setEditing("address")} />
          <Button
            title="Forget server"
            destructive
            disabled={busy}
            action={() => {
              close();
              forget(server);
            }}
          />
        </View>
      )}
    </ThemedModal>
  );
}
