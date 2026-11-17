import { useEffect, useMemo, useState } from "react";
import { Keyboard } from "react-native";
import {
  catalog_edit_item,
  metadata_history,
  metadata_inspect,
  metadata_reset_override,
  metadata_restore,
  type Api,
} from "@foxytail/sdk";
import type { Item, components } from "@foxytail/contracts";
import {
  metadataChanged,
  metadataDraft,
  metadataFields,
  metadataLock,
  metadataLocksChanged,
  metadataPatch,
  type MetadataDraft,
} from "@foxytail/features";

type Record = components["schemas"]["MetadataRecord"];
type History = components["schemas"]["MetadataHistory"];

export function useMetadataRecord(
  api: Api,
  item: Item,
  run: (work: () => Promise<void>) => Promise<void>,
  onSaved?: () => Promise<void>,
) {
  const [record, setRecord] = useState<Record | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [draft, setDraft] = useState<MetadataDraft | null>(null);
  const [locks, setLocks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const fields = useMemo(
    () => metadataFields(item.kind, record?.metadata ?? item.metadata),
    [item.kind, item.metadata, record],
  );
  const baseline = useMemo(() => (record ? metadataDraft(record, fields) : null), [record, fields]);
  const changed = Boolean(
    record &&
    draft &&
    baseline &&
    (metadataChanged(draft, baseline) || metadataLocksChanged(locks, record.locked_fields)),
  );
  const load = async () => {
    const [next, entries] = await Promise.all([
      metadata_inspect(api, { id: item.id }),
      metadata_history(api, { id: item.id }),
    ]);
    setRecord(next);
    setHistory(entries);
    setDraft(metadataDraft(next, metadataFields(item.kind, next.metadata)));
    setLocks(next.locked_fields);
  };
  useEffect(() => {
    void run(load);
  }, [api, item.id]);
  const work = (task: () => Promise<void>) =>
    run(async () => {
      Keyboard.dismiss();
      setBusy(true);
      try {
        await task();
      } finally {
        setBusy(false);
      }
    });
  return {
    record,
    history,
    draft,
    locks,
    fields,
    busy,
    saved,
    changed,
    load,
    update(next: MetadataDraft) {
      setDraft(next);
      setSaved(false);
    },
    lock(field: string, locked: boolean) {
      setLocks((current) => metadataLock(current, field, locked));
      setSaved(false);
    },
    revert() {
      if (!record || !baseline) return;
      setDraft(baseline);
      setLocks(record.locked_fields);
    },
    save() {
      if (busy || !record || !draft || !draft.title.trim()) return;
      void work(async () => {
        await catalog_edit_item(
          api,
          { id: item.id },
          {
            title: draft.title.trim(),
            metadata: metadataPatch(record.metadata, fields, draft),
            locked_fields: locks,
          },
        );
        await load();
        await onSaved?.();
        setSaved(true);
      });
    },
    reset(field: string) {
      void work(async () => {
        await metadata_reset_override(api, { id: item.id, field });
        await load();
        await onSaved?.();
      });
    },
    restore(entry: number, restored: () => void) {
      void work(async () => {
        await metadata_restore(api, { id: item.id, history_id: entry });
        await load();
        await onSaved?.();
        restored();
      });
    },
  };
}

export type MetadataRecordState = ReturnType<typeof useMetadataRecord>;
