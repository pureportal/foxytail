import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState, Image, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { DeviceInvitations, deviceInvitationStatusLabels, message } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import Media from "./specs/NativeMedia";
import { ErrorNotice } from "./Notices";
import { Text } from "./ThemedText";

const terminalStates = ["consumed", "denied", "cancelled", "expired"];
const copyLabels = ["Copy invitation", "Invitation copied"];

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
    state.invitation && !state.error && status === "pending" && !state.review?.userCode
      ? state.invitation.invitationUri
      : "";
  useEffect(() => () => model.clear(), [model]);
  useEffect(() => {
    onCode(state.review?.userCode ?? undefined);
  }, [state.review?.userCode, onCode]);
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
        {state.error !== null && <ErrorNotice message={message(state.error)} />}
      </View>
    );
  return (
    <View style={styles.form}>
      <Text accessibilityRole="text" style={styles.text}>
        {deviceInvitationStatusLabels[status]}
        {!terminal &&
          ` · Expires ${new Date(state.invitation.expiresAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}`}
      </Text>
      <View style={{ width: 220, height: 220 }}>
        {image !== "" && (
          <Image
            source={{ uri: image }}
            style={{ width: 220, height: 220 }}
            resizeMode="contain"
            accessibilityLabel="Device invitation QR code"
          />
        )}
      </View>
      <View style={styles.row}>
        {terminal ? (
          <Button title="Close invitation" action={() => model.clear()} />
        ) : (
          <Button title="Cancel invitation" busy={state.busy} action={() => void model.cancel()} />
        )}
        {uri !== "" && (
          <Button
            title={copied ? "Invitation copied" : "Copy invitation"}
            alternatives={copyLabels}
            disabled={state.busy}
            action={() =>
              void Media.copyText(uri).then(
                () => setCopied(true),
                (failure: unknown) => setProblem(message(failure)),
              )
            }
          />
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
        <ErrorNotice message={problem || message(state.error)} />
      )}
    </View>
  );
}
