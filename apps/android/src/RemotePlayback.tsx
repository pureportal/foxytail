import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import type { RemoteReceiver } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { message, watchRemoteReceivers } from "@foxytail/features";
import { Text } from "./ThemedText";
import { Button, IconButton, useStyles } from "./controls";
import { ThemedModal } from "./ThemedModal";

type Props = {
  api: Api;
  target: RemoteReceiver | null;
  choose: (target: RemoteReceiver | null) => void;
  stop: () => void;
};

export function RemotePlaybackButton(props: Props) {
  const [open, setOpen] = useState(false);
  const { target } = props;
  return (
    <>
      <IconButton
        icon="cast"
        label={target ? `Playing on ${target.name}` : "Play on TV"}
        active={Boolean(target)}
        action={() => setOpen(true)}
      />
      {open && <RemotePicker {...props} close={() => setOpen(false)} />}
    </>
  );
}

function RemotePicker({ api, target, choose, stop, close }: Props & { close: () => void }) {
  const styles = useStyles();
  const [receivers, setReceivers] = useState<RemoteReceiver[] | null>(null);
  const [error, setError] = useState("");
  useEffect(
    () =>
      watchRemoteReceivers(
        api,
        (next) => {
          setReceivers(next);
          setError("");
        },
        (failure) => setError(message(failure)),
      ),
    [api],
  );
  const pick = (receiver: RemoteReceiver | null) => {
    choose(receiver);
    close();
  };
  return (
    <ThemedModal title="Play on" close={close}>
      <View style={{ gap: 8 }}>
        {error !== "" && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        <Button
          icon="devices"
          title="This device"
          selected={!target}
          preferredFocus
          action={() => pick(null)}
        />
        {receivers?.map((receiver) => (
          <Button
            key={receiver.id}
            icon="series"
            title={receiver.local ? receiver.name : `${receiver.name} · Remote`}
            selected={target?.id === receiver.id}
            action={() => pick(receiver)}
          />
        ))}
        {receivers === null ? (
          <ActivityIndicator accessibilityLabel="Finding TVs" />
        ) : (
          receivers.length === 0 && <Text style={styles.muted}>No TVs available</Text>
        )}
        {target && (
          <Button
            icon="close"
            title={`Stop on ${target.name}`}
            action={() => {
              stop();
              close();
            }}
          />
        )}
      </View>
    </ThemedModal>
  );
}
