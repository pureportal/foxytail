import { useState } from "react";
import { Linking, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import {
  enableMetadataProvider,
  metadataProviderDraft,
  saveMetadataProvider,
  type MetadataProvider,
} from "@foxytail/features";
import { Button, Field, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { Dialog } from "./Dialog";
import { useAction } from "./actions";

const emailPattern = /^[^\s@]+@[^\s@]+$/;

function validHours(value: string) {
  const hours = Number(value);
  return value.trim() !== "" && Number.isFinite(hours) && hours >= 0 && hours <= 24;
}

function ContactField({
  value,
  change,
  editable,
}: {
  value: string;
  change: (value: string) => void;
  editable: boolean;
}) {
  return (
    <Field
      label="Contact email"
      value={value}
      onChangeText={change}
      keyboardType="email-address"
      autoCapitalize="none"
      autoCorrect={false}
      maxLength={254}
      editable={editable}
    />
  );
}

export function ProviderEdit({
  api,
  provider,
  integration,
  refresh,
  close,
}: {
  api: Api;
  provider: MetadataProvider;
  integration?: Integration;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { busy, error, act } = useAction();
  const [initial] = useState(() => metadataProviderDraft(provider, integration));
  const [draft, setDraft] = useState(initial);
  const change = (next: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...next }));
  const keyed = provider.kind === "tmdb" || Boolean(provider.keyUrl);
  const contact = provider.kind === "musicbrainz";
  const valid =
    draft.url.trim() !== "" &&
    (!provider.keyUrl || integration || draft.secret !== "") &&
    (!contact || emailPattern.test(draft.contact)) &&
    (Boolean(provider.keyUrl) || validHours(draft.cacheHours));
  return (
    <Dialog
      title={`Edit ${provider.name}`}
      close={close}
      busy={busy}
      dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
      error={error}
    >
      <Field
        label="URL"
        value={draft.url}
        onChangeText={(url) => change({ url })}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={2048}
        editable={!busy}
      />
      {keyed && (
        <Field
          label="API key"
          value={draft.secret}
          onChangeText={(secret) => change({ secret })}
          placeholder="Unchanged"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={4096}
          editable={!busy}
        />
      )}
      {contact && (
        <ContactField
          value={draft.contact}
          change={(value) => change({ contact: value })}
          editable={!busy}
        />
      )}
      {!provider.keyUrl && (
        <Field
          label="Cache duration (hours)"
          value={draft.cacheHours}
          onChangeText={(cacheHours) => change({ cacheHours })}
          keyboardType="decimal-pad"
          maxLength={8}
          editable={!busy}
        />
      )}
      <Button
        title="Save provider"
        primary
        busy={busy}
        disabled={!valid}
        action={() =>
          void act(async () => {
            await saveMetadataProvider(api, provider, integration, draft);
            await refresh();
            close();
          })
        }
      />
    </Dialog>
  );
}

export function ProviderSetup({
  api,
  provider,
  refresh,
  close,
}: {
  api: Api;
  provider: MetadataProvider;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const { busy, error, act } = useAction();
  const [secret, setSecret] = useState("");
  const [contact, setContact] = useState("");
  const keyUrl = provider.keyUrl;
  const valid = keyUrl ? secret.trim() !== "" : emailPattern.test(contact);
  return (
    <Dialog
      title={`Enable ${provider.name}`}
      close={close}
      busy={busy}
      dirty={secret !== "" || contact !== ""}
      error={error}
    >
      {keyUrl ? (
        <>
          <Field
            label="API key"
            value={secret}
            onChangeText={setSecret}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={4096}
            editable={!busy}
          />
          {Platform.isTV ? (
            <Text style={styles.muted}>{keyUrl}</Text>
          ) : (
            <Button
              title={`Get an ${provider.name} API key`}
              action={() => void act(() => Linking.openURL(keyUrl))}
            />
          )}
        </>
      ) : (
        <ContactField value={contact} change={setContact} editable={!busy} />
      )}
      <Button
        title={`Enable ${provider.name}`}
        primary
        busy={busy}
        disabled={!valid}
        action={() =>
          void act(async () => {
            await enableMetadataProvider(api, provider, { secret, contact });
            await refresh();
            close();
          })
        }
      />
    </Dialog>
  );
}
