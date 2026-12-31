import { useEffect, useState } from "react";
import { Image, Linking, Platform, View } from "react-native";
import {
  cancel_youtube_sign_in,
  start_youtube_sign_in,
  poll_youtube_sign_in,
  type Api,
} from "@foxytail/sdk";
import type { YoutubeAccount } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Button, useStyles } from "../controls";
import { Icon } from "../Icon";
import Media from "../specs/NativeMedia";
import { ErrorNotice } from "../Notices";
import { Text } from "../ThemedText";
import { usePalette } from "../palette";
import { textStyles } from "../typography";

const copyLabels = ["Copy code", "Code copied"];

export function YoutubeSignIn({
  api,
  account,
  onChange,
}: {
  api: Api;
  account: YoutubeAccount;
  onChange: (account: YoutubeAccount) => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const pending = account.signIn;
  const url = pending?.url;
  useEffect(() => {
    if (!Platform.isTV || !url) return;
    let active = true;
    setQr("");
    Media.connectionQrCode(url).then(
      (encoded) => active && setQr(encoded),
      () => active && setQr(""),
    );
    return () => {
      active = false;
    };
  }, [url]);
  useEffect(() => {
    if (!pending) return;
    let active = true;
    const timer = setTimeout(
      () =>
        void poll_youtube_sign_in(api).then(
          (next) => active && onChange(next),
          (failure: unknown) => {
            if (!active) return;
            setError(message(failure));
            onChange({ ...account, signIn: null });
          },
        ),
      Math.max(2, pending.intervalSeconds) * 1000,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, account, pending, onChange]);
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      onChange(await start_youtube_sign_in(api));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 }}>
      <Icon name="youtube" size={48} color={palette.accent} />
      <Text accessibilityRole="header" style={textStyles.title}>
        YouTube
      </Text>
      {pending ? (
        <View style={{ alignItems: "center", gap: 12 }}>
          <View style={[styles.row, { gap: 24, justifyContent: "center" }]}>
            {Platform.isTV && (
              <View style={{ width: 180, height: 180 }}>
                {qr !== "" && (
                  <Image
                    source={{ uri: qr }}
                    style={{ width: 180, height: 180 }}
                    resizeMode="contain"
                    accessible={false}
                  />
                )}
              </View>
            )}
            <View style={{ alignItems: "center", gap: 8 }}>
              <Text style={[textStyles.body, { color: palette.muted }]}>
                Enter this code at {pending.url.replace(/^https?:\/\/(www\.)?/, "")}
              </Text>
              <Text selectable style={[textStyles.display, { letterSpacing: 4 }]}>
                {pending.code}
              </Text>
            </View>
          </View>
          {!Platform.isTV && (
            <View style={[styles.row, { justifyContent: "center" }]}>
              <Button
                primary
                title="Open Google"
                action={() => void Linking.openURL(pending.url)}
              />
              <Button
                title={copied ? "Code copied" : "Copy code"}
                alternatives={copyLabels}
                action={() =>
                  void Media.copyText(pending.code).then(
                    () => setCopied(true),
                    (failure: unknown) => setError(message(failure)),
                  )
                }
              />
            </View>
          )}
          <Text style={styles.muted}>Waiting for Google</Text>
          <Button
            title="Cancel"
            action={() =>
              void cancel_youtube_sign_in(api).then(
                () => onChange({ ...account, signIn: null }),
                (failure: unknown) => setError(message(failure)),
              )
            }
          />
        </View>
      ) : (
        <Button
          primary
          preferredFocus
          busy={busy}
          title="Sign in with Google"
          action={() => void start()}
        />
      )}
      {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
    </View>
  );
}
