import { Text } from "./ThemedText";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { control_download, type Api } from "@foxytail/sdk";
import type { MediaRequest } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { Choice } from "./Choice";
import { ThemedModal } from "./ThemedModal";

export type NzbFile = { name: string; nzb: string };
export type NzbSelection = {
  file: NzbFile | null;
  choose: () => Promise<void>;
  clear: (file: NzbFile) => void;
  unlocked: boolean;
  pendingUnlock: boolean;
};

export function NzbUpload({
  api,
  requests,
  busy,
  changed,
  run,
  selection,
  close,
}: {
  api: Api;
  requests: MediaRequest[];
  busy: boolean;
  changed: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  selection: NzbSelection;
  close: () => void;
}) {
  const styles = useStyles();
  const [request, setRequest] = useState("");
  const file = selection.file;
  const [working, setWorking] = useState(false);
  const generation = useRef(0);
  const approved = requests.filter((request) => request.status === "monitoring");
  const wanted =
    approved.find((value) => value.id === request) ?? (request || file ? undefined : approved[0]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function choose() {
    const scope = generation.current;
    if (wanted) setRequest(wanted.id);
    setWorking(true);
    try {
      await selection.choose();
    } finally {
      if (scope === generation.current) setWorking(false);
    }
  }
  async function submit() {
    if (!file || !wanted) return;
    const scope = generation.current;
    setWorking(true);
    try {
      await control_download(api, {
        action: "submit",
        requestId: wanted.id,
        nzb: file.nzb,
      });
      selection.clear(file);
      if (scope !== generation.current) return;
      close();
      await changed();
    } finally {
      if (scope === generation.current) setWorking(false);
    }
  }
  return (
    <ThemedModal title="Upload NZB" close={close}>
      <View style={styles.form}>
        <View style={styles.row}>
          <Choice
            label="Request"
            value={wanted?.id ?? ""}
            options={approved.map((request) => ({ id: request.id, label: request.title }))}
            disabled={busy || working}
            change={setRequest}
          />
        </View>
        <View style={styles.row}>
          <Button
            preferredFocus={!file}
            title={selection.unlocked ? "Lock and choose NZB" : "Choose NZB"}
            disabled={busy || working}
            action={() => void run(choose)}
          />
        </View>
        <Text numberOfLines={1} style={styles.text}>
          {selection.pendingUnlock
            ? "Unlock to submit the NZB."
            : file
              ? file.name || "NZB selected"
              : ""}
        </Text>
        <View style={styles.row}>
          <Button
            primary
            preferredFocus={Boolean(file)}
            title="Submit NZB"
            disabled={busy || working || !file || !wanted}
            action={() => void run(submit)}
          />
        </View>
      </View>
    </ThemedModal>
  );
}
