import { Text } from "./ThemedText";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { ApiError, downloads_action, type Api } from "@foxytail/sdk";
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
      const result = await downloads_action(api, {
        action: "submit",
        request_id: wanted.id,
        nzb: file.nzb,
      });
      if (
        typeof result !== "object" ||
        result === null ||
        !("acquisition_id" in result) ||
        typeof result.acquisition_id !== "string"
      )
        throw new ApiError("invalid_provider_response", 502);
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
          <Button
            preferredFocus={!file}
            title={selection.unlocked ? "Lock and choose NZB" : "Choose NZB"}
            disabled={busy || working}
            action={() => void run(choose)}
          />
        </View>
        {file && <Text style={styles.text}>{file.name || "NZB selected"}</Text>}
        {selection.pendingUnlock && <Text style={styles.text}>Unlock to submit the NZB.</Text>}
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
