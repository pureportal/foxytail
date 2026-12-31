import { Text } from "./ThemedText";
import { useEffect, useState } from "react";
import { Image, Platform, View } from "react-native";
import type { DeviceChallenge } from "@foxytail/sdk";
import Media from "./specs/NativeMedia";
import { useStyles } from "./controls";

export function PairingCode({
  challenge,
  run,
}: {
  challenge: DeviceChallenge;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [image, setImage] = useState("");
  const url = challenge.verification_uri_complete;
  useEffect(() => {
    if (!Platform.isTV) return;
    let active = true;
    setImage("");
    void run(async () => {
      try {
        const encoded = await Media.connectionQrCode(url);
        if (active) setImage(encoded);
      } catch (error) {
        if (active) throw error;
      }
    });
    return () => {
      active = false;
    };
  }, [url, run]);
  return (
    <View style={[styles.row, { gap: 16 }]}>
      {Platform.isTV && (
        <View style={{ width: 128, height: 128 }}>
          {image && (
            <Image
              source={{ uri: image }}
              style={{ width: 128, height: 128 }}
              resizeMode="contain"
              accessible={false}
            />
          )}
        </View>
      )}
      <View style={{ flex: 1, minWidth: 240 }}>
        <Text
          selectable={!Platform.isTV}
          style={[styles.heading, { fontSize: 32, letterSpacing: 3 }]}
        >
          {challenge.user_code}
        </Text>
        <Text selectable={!Platform.isTV} style={styles.text}>
          {challenge.verification_uri}
        </Text>
      </View>
    </View>
  );
}
