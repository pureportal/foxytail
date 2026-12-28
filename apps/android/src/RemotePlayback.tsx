import { useMemo, useState, useSyncExternalStore } from "react";
import { ScrollView } from "react-native";
import type { RemoteCommand, RemoteReceiver } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { RemoteControl, message } from "@foxytail/features";
import { Text } from "./ThemedText";
import { Button, IconButton, Loading, useStyles } from "./controls";
import { RemoteControls } from "./RemoteControls";
import { ThemedModal } from "./ThemedModal";

type Props = {
  api: Api;
  target: RemoteReceiver | null;
  choose: (target: RemoteReceiver | null) => void;
  continueHere: (receiver: RemoteReceiver) => void;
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
      {open && <RemotePanel {...props} close={() => setOpen(false)} />}
    </>
  );
}

function receiverLabel({ name, local, playback }: RemoteReceiver) {
  if (playback) return `${name} · ${playback.title}`;
  return local ? name : `${name} · Remote`;
}

function RemotePanel({ api, target, choose, continueHere, close }: Props & { close: () => void }) {
  const styles = useStyles();
  const control = useMemo(() => new RemoteControl(api), [api]);
  const { receivers, readAt, error } = useSyncExternalStore(control.subscribe, control.getSnapshot);
  const [sendError, setSendError] = useState<unknown>(null);
  const problem = sendError ?? error;
  const active = receivers?.find((receiver) => receiver.id === target?.id);
  const pick = (receiver: RemoteReceiver | null) => {
    choose(receiver);
    if (!receiver?.playback) close();
  };
  const send = (receiver: RemoteReceiver, command: RemoteCommand) => {
    setSendError(null);
    void control.send(receiver.id, command).catch(setSendError);
  };
  return (
    <ThemedModal title={active?.playback ? active.name : "Play on"} close={close}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
        {problem !== null && (
          <Text accessibilityRole="alert" style={styles.error}>
            {message(problem)}
          </Text>
        )}
        {active?.playback && (
          <RemoteControls
            receiver={active}
            readAt={readAt}
            send={(command) => send(active, command)}
            continueHere={() => {
              close();
              continueHere(active);
            }}
          />
        )}
        <Button icon="devices" title="This device" selected={!target} action={() => pick(null)} />
        {receivers?.map((receiver) => (
          <Button
            key={receiver.id}
            icon="series"
            title={receiverLabel(receiver)}
            selected={target?.id === receiver.id}
            action={() => pick(receiver)}
          />
        ))}
        {receivers === null ? (
          <Loading label="Finding TVs" />
        ) : (
          receivers.length === 0 && <Text style={styles.muted}>No TVs available</Text>
        )}
      </ScrollView>
    </ThemedModal>
  );
}
