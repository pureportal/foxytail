import { Text } from "./ThemedText";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { ApiError, integrations_action, type Api } from "@foxytail/sdk";
import type { Library, MediaRequest } from "@foxytail/contracts";
import { Button, Field, useStyles } from "./controls";
import { Choice } from "./Choice";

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
  service,
  requests,
  libraries,
  busy,
  changed,
  run,
  selection,
}: {
  api: Api;
  service: string;
  requests: MediaRequest[];
  libraries: Library[];
  busy: boolean;
  changed: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  selection: NzbSelection;
}) {
  const styles = useStyles();
  const [request, setRequest] = useState("");
  const [library, setLibrary] = useState("");
  const [category, setCategory] = useState("");
  const file = selection.file;
  const [working, setWorking] = useState(false);
  const generation = useRef(0);
  const approved = requests.filter((request) => request.status === "monitoring");
  const wanted =
    approved.find((value) => value.id === request) ?? (request || file ? undefined : approved[0]);
  const targets = libraries.filter(
    (library) =>
      Boolean(wanted && library.kinds.includes(wanted.kind)) &&
      library.protected === wanted?.protected,
  );
  const destination = targets.some((value) => value.id === library) ? library : "";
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
      const result = await integrations_action(
        api,
        { id: service },
        {
          action: "submit",
          request_id: wanted.id,
          nzb: file.nzb,
          category,
          library_id: destination || null,
        },
      );
      if (
        typeof result !== "object" ||
        result === null ||
        !("acquisition_id" in result) ||
        typeof result.acquisition_id !== "string"
      )
        throw new ApiError("invalid_provider_response", 502);
      selection.clear(file);
      if (scope !== generation.current) return;
      await changed();
    } finally {
      if (scope === generation.current) setWorking(false);
    }
  }
  return (
    <View style={styles.form}>
      <Choice
        label="Request"
        value={wanted?.id ?? ""}
        options={approved.map((request) => ({ id: request.id, label: request.title }))}
        disabled={busy || working}
        change={(id) => {
          setRequest(id);
          setLibrary("");
        }}
      />
      <Choice
        label="Import library"
        value={destination}
        disabled={busy || working}
        options={[
          { id: "", label: "None" },
          ...targets.map((library) => ({ id: library.id, label: library.name })),
        ]}
        change={setLibrary}
      />
      <Button
        title={selection.unlocked ? "Lock and choose NZB" : "Choose NZB"}
        disabled={busy || working}
        action={() => void run(choose)}
      />
      {file && <Text style={styles.text}>{file.name || "NZB selected"}</Text>}
      {selection.pendingUnlock && <Text style={styles.text}>Unlock to submit the NZB.</Text>}
      <Field
        label="Category"
        value={category}
        onChangeText={setCategory}
        editable={!busy && !working}
        maxLength={128}
      />
      <Button
        title="Submit NZB"
        disabled={busy || working || !file || !wanted}
        action={() => void run(submit)}
      />
    </View>
  );
}
