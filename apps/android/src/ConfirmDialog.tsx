import { useSyncExternalStore } from "react";
import { View } from "react-native";
import { Button, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

export type DialogButton = {
  text: string;
  style?: "cancel" | "default" | "destructive";
  onPress?: () => void;
};

type DialogRequest = {
  title: string;
  message?: string;
  buttons: DialogButton[];
};

let queue: readonly DialogRequest[] = [];
const listeners = new Set<() => void>();

function publish(next: readonly DialogRequest[]) {
  queue = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function showDialog(title: string, message: string | undefined, buttons: DialogButton[]) {
  publish([...queue, { title, message, buttons }]);
}

export function DialogHost() {
  const styles = useStyles();
  const pending = useSyncExternalStore(subscribe, () => queue);
  const request = pending[0];
  if (!request) return null;
  const choose = (button: DialogButton | undefined) => {
    publish(queue.slice(1));
    button?.onPress?.();
  };
  const cancel = request.buttons.find((button) => button.style === "cancel");
  return (
    <ThemedModal title={request.title} close={() => choose(cancel)}>
      {request.message !== undefined && <Text style={styles.text}>{request.message}</Text>}
      <View style={[styles.row, { justifyContent: "flex-end" }]}>
        {request.buttons.map((button, index) => (
          <Button
            key={`${index}:${button.text}`}
            title={button.text}
            preferredFocus={button === (cancel ?? request.buttons[0])}
            primary={button.style === "default" || button.style === undefined}
            destructive={button.style === "destructive"}
            action={() => choose(button)}
          />
        ))}
      </View>
    </ThemedModal>
  );
}
