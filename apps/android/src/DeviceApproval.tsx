import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { Button, Field, useStyles } from "./controls";

const userCode = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-?[BCDFGHJKLMNPQRSTVWXZ]{4}$/;

export function DeviceApproval({
  api,
  initialCode,
  run,
}: {
  api: Api;
  initialCode?: string;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [code, setCode] = useState("");
  useEffect(() => {
    if (initialCode) setCode(initialCode.toUpperCase());
  }, [initialCode]);
  return (
    <View style={styles.form}>
      <Field
        label="Device code"
        value={code}
        maxLength={9}
        autoCapitalize="characters"
        autoCorrect={false}
        onChangeText={(value) => setCode(value.toUpperCase())}
      />
      <View style={styles.row}>
        <Button
          title="Review in browser"
          disabled={!userCode.test(code)}
          action={() =>
            void run(() =>
              Linking.openURL(`${api.origin}/activate?code=${encodeURIComponent(code)}`),
            )
          }
        />
      </View>
    </View>
  );
}
