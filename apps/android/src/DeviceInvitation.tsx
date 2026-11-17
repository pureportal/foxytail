import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState, Image, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { DeviceInvitations, deviceInvitationStatusLabels, message } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import Media from "./specs/NativeMedia";
import { Text } from "./ThemedText";

const terminalStates = ["consumed", "denied", "cancelled", "expired"];

export function DeviceInvitation({
  api,
  onCode,
}: {
  api: Api;
  onCode: (code: string | undefined) => void;
}) {
  const styles = useStyles();
  const model = useMemo(() => new DeviceInvitations(api.sessionClient()), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [image, setImage] = useState("");
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState("");
  const status = state.review?.status ?? "pending";
  const terminal = terminalStates.includes(status);
  const uri =
    state.invitation && !state.error && status === "pending" && !state.review?.user_code
      ? state.invitation.invitation_uri
      : "";
  useEffect(() => () => model.clear(), [model]);
  useEffect(() => {
    onCode(state.review?.user_code ?? undefined);
  }, [state.review?.user_code, onCode]);
  useEffect(() => {
    let active = true;
    setImage("");
    setCopied(false);
    setProblem("");
    if (uri)
      Media.connectionQrCode(uri).then(
        (encoded) => active && setImage(encoded),
        (failure: unknown) => active && setProblem(message(failure)),
      );
    return () => {
      active = false;
    };
  }, [uri]);
  useEffect(() => {
    if (!state.invitation || state.busy || terminal || state.error) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (AppState.currentState !== "active") return;
      await model.refresh();
      if (!stopped) timer = setTimeout(() => void refresh(), 3000);
    };
    const subscription = AppState.addEventListener("change", (next) => {
      clearTimeout(timer);
      if (next === "active") void refresh();
    });
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [model, state.invitation, state.busy, terminal, state.error]);
  if (!state.invitation)
    return (
      <View style={styles.form}>
        <View style={styles.row}>
          <Button title="Create invitation" busy={state.busy} action={() => void model.create()} />
        </View>
        {state.error !== null && (
          <Text accessibilityRole="alert" style={styles.error}>
            {message(state.error)}
          </Text>
        )}
      </View>
    );
  return (
    <View style={styles.form}>
      <Text accessibilityRole="text" style={styles.text}>
        {deviceInvitationStatusLabels[status]}
        {!terminal &&
          ` · Expires ${new Date(state.invitation.expires_at).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}`}
      </Text>
      {image !== "" && (
        <Image
          source={{ uri: image }}
          style={{ width: 220, height: 220 }}
          resizeMode="contain"
          accessibilityLabel="Device invitation QR code"
        />
      )}
      <View style={styles.row}>
        {uri !== "" && (
          <Button
            title={copied ? "Invitation copied" : "Copy invitation"}
            disabled={state.busy}
            action={() =>
              void Media.copyText(uri).then(
                () => setCopied(true),
                (failure: unknown) => setProblem(message(failure)),
              )
            }
          />
        )}
        {terminal ? (
          <Button title="Close invitation" action={() => model.clear()} />
        ) : (
          <Button title="Cancel invitation" busy={state.busy} action={() => void model.cancel()} />
        )}
        {state.error !== null && (
          <Button
            title="Retry invitation"
            disabled={state.busy}
            action={() => void model.refresh()}
          />
        )}
      </View>
      {(problem !== "" || state.error !== null) && (
        <Text accessibilityRole="alert" style={styles.error}>
          {problem || message(state.error)}
        </Text>
      )}
    </View>
  );
}
