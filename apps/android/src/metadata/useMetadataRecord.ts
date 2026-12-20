import { useEffect, useMemo, useState } from "react";
import { Keyboard } from "react-native";
import {
  allPages,
  update_item,
  list_metadata_history,
  get_item_metadata,
  delete_metadata_override,
  restore_metadata,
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
    (metadataChanged(draft, baseline) || metadataLocksChanged(locks, record.lockedFields)),
  );
  const load = async () => {
    const [next, entries] = await Promise.all([
      get_item_metadata(api, { id: item.id }),
      allPages((query) => list_metadata_history(api, { id: item.id }, query)),
    ]);
    setRecord(next);
    setHistory(entries);
    setDraft(metadataDraft(next, metadataFields(item.kind, next.metadata)));
    setLocks(next.lockedFields);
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
      setLocks(record.lockedFields);
    },
    save() {
      if (busy || !record || !draft || !draft.title.trim()) return;
      void work(async () => {
        await update_item(
          api,
          { id: item.id },
          {
            title: draft.title.trim(),
            metadata: metadataPatch(record.metadata, fields, draft),
            lockedFields: locks,
          },
        );
        await load();
        await onSaved?.();
        setSaved(true);
      });
    },
    reset(field: string) {
      void work(async () => {
        await delete_metadata_override(api, { id: item.id, field });
        await load();
        await onSaved?.();
      });
    },
    restore(entry: number, restored: () => void) {
      void work(async () => {
        await restore_metadata(api, { id: item.id }, { historyId: entry });
        await load();
        await onSaved?.();
        restored();
      });
    },
  };
}

export type MetadataRecordState = ReturnType<typeof useMetadataRecord>;
