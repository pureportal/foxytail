import { useState } from "react";
import { ScrollView } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl } from "@foxytail/features";
import { Button, Field, useStyles } from "../controls";
import { ThemedModal } from "../ThemedModal";

export function IndexerForm({
  api,
  integration,
  run,
  refresh,
  close,
}: {
  api: Api;
  integration?: Integration;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState(integration?.name ?? "");
  const [url, setUrl] = useState(integration?.base_url ?? "");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = Boolean(name.trim() && url.trim() && (integration || secret));
  const save = () => {
    setBusy(true);
    void run(async () => {
      try {
        const base_url = integrationUrl(url);
        if (integration)
          await api.request(`/api/v1/integrations/${integration.id}`, "PUT", {
            name,
            base_url,
            ...(secret ? { secret } : {}),
          });
        else
          await api.request("/api/v1/integrations", "POST", {
            kind: "newznab",
            name,
            base_url,
            secret,
          });
        await refresh();
        close();
      } finally {
        setBusy(false);
      }
    });
  };
  return (
    <ThemedModal title={integration ? `Edit ${integration.name}` : "Add indexer"} close={close}>
      <ScrollView
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
      >
        <Field label="Name" value={name} onChangeText={setName} maxLength={80} editable={!busy} />
        <Field
          label="URL"
          value={url}
          onChangeText={setUrl}
          maxLength={2048}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
        />
        <Field
          label="API key"
          value={secret}
          onChangeText={setSecret}
          maxLength={4096}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          placeholder={integration ? "Unchanged" : undefined}
          editable={!busy}
        />
        <Button
          title={integration ? "Save indexer" : "Add indexer"}
          primary
          disabled={!ready}
          busy={busy}
          action={save}
        />
      </ScrollView>
    </ThemedModal>
  );
}
