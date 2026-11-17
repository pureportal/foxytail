import { useEffect, useState } from "react";
import { Image, Platform, View } from "react-native";
import { checkServer, connectionOptions, type Api } from "@foxytail/sdk";
import Media from "../specs/NativeMedia";
import { nativeTransport } from "../transport";
import { Button, useStyles } from "../controls";
import { Text } from "../ThemedText";

type Run = (work: () => Promise<void>) => Promise<void>;

export function ConnectionDetails({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [publicUrl, setPublicUrl] = useState("");
  const [qr, setQr] = useState("");
  const [status, setStatus] = useState("");
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const options = await connectionOptions(api);
      if (active) setPublicUrl(options.public_url);
    });
    return () => {
      active = false;
    };
  }, [api, run]);
  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.section}>
        Connection details
      </Text>
      <Text selectable={!Platform.isTV} style={styles.text}>
        {publicUrl || api.origin}
      </Text>
      <View style={styles.row}>
        {publicUrl !== "" && (
          <Button
            title="Copy URL"
            action={() =>
              void run(async () => {
                await Media.copyText(publicUrl);
                setStatus("URL copied.");
              })
            }
          />
        )}
        {publicUrl !== "" && (
          <Button
            title={qr ? "Hide QR" : "Show QR"}
            action={() =>
              qr ? setQr("") : void run(async () => setQr(await Media.connectionQrCode(publicUrl)))
            }
          />
        )}
        <Button
          title={testing ? "Testing…" : "Test connection"}
          busy={testing}
          action={() => {
            setTesting(true);
            setStatus("");
            void run(async () => {
              try {
                await checkServer(api.origin, nativeTransport);
                setStatus("Server is reachable.");
              } finally {
                setTesting(false);
              }
            });
          }}
        />
      </View>
      {qr !== "" && (
        <Image
          source={{ uri: qr }}
          style={{ width: 220, height: 220 }}
          resizeMode="contain"
          accessibilityLabel="Server address QR code"
        />
      )}
      {status !== "" && (
        <Text accessibilityRole="alert" style={styles.text}>
          {status}
        </Text>
      )}
    </View>
  );
}
