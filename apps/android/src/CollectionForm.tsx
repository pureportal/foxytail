import { useState, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import type { Collection } from "@foxytail/contracts";
import type { Collections } from "@foxytail/features";
import { Choice } from "./Choice";
import { ActionRow, Button, Field } from "./controls";
import { ThemedModal } from "./ThemedModal";

export function CollectionForm({
  model,
  run,
  close,
  selected,
}: {
  model: Collections;
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
  selected?: Collection;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [name, setName] = useState(selected?.name ?? "");
  const [library, setLibrary] = useState(state.library || (state.libraries[0]?.id ?? ""));
  const disabled = state.busy || state.loading;
  const ready = !disabled && Boolean(name.trim()) && Boolean(selected || library);
  const save = () => {
    if (!ready) return;
    void run(async () => {
      if (selected) await model.rename(name, selected);
      else await model.create(name, library);
      close();
    });
  };
  return (
    <ThemedModal
      title={selected ? "Rename collection" : "Create collection"}
      close={close}
      closeDisabled={state.busy}
    >
      <Field
        label="Name"
        autoFocus={!Platform.isTV}
        value={name}
        maxLength={120}
        editable={!state.busy}
        returnKeyType="done"
        onChangeText={setName}
        onSubmitEditing={save}
      />
      {!selected && state.libraries.length > 1 && (
        <Choice
          label="Library"
          options={state.libraries.map((entry) => ({ id: entry.id, label: entry.name }))}
          value={library}
          change={setLibrary}
          disabled={state.busy}
        />
      )}
      <ActionRow>
        <Button primary title={selected ? "Save" : "Create"} disabled={!ready} action={save} />
        <Button title="Cancel" disabled={state.busy} action={close} />
      </ActionRow>
    </ThemedModal>
  );
}
