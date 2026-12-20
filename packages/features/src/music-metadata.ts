import type { MusicEntityKind, MusicEntityMetadata, MusicEntityHistory } from "@foxytail/contracts";
import {
  ApiError,
  get_music_metadata,
  update_music_metadata,
  list_music_metadata_history,
  restore_music_metadata,
  type Api,
} from "@foxytail/sdk";

export const musicMetadataFields = {
  artist: [{ key: "name", label: "Name", required: true }],
  release: [
    { key: "title", label: "Title", required: true },
    { key: "edition", label: "Edition", required: false },
    { key: "catalog_number", label: "Catalog number", required: false },
    { key: "label", label: "Label", required: false },
    { key: "year", label: "Year", required: false },
  ],
} as const;

interface State {
  record: MusicEntityMetadata | null;
  draft: Record<string, string>;
  custom: string[];
  history: MusicEntityHistory[];
  historyCursor: string | null;
  loading: boolean;
  saving: boolean;
  historyLoading: boolean;
  conflict: boolean;
}

function empty(): State {
  return {
    record: null,
    draft: {},
    custom: [],
    history: [],
    historyCursor: null,
    loading: false,
    saving: false,
    historyLoading: false,
    conflict: false,
  };
}

function textBytes(value: string) {
  let size = 0;
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) return Infinity;
    size += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
  }
  return size;
}

export class MusicMetadata {
  private state = empty();
  private listeners = new Set<() => void>();
  private generation = 0;
  private api: Api;
  readonly kind: MusicEntityKind;
  readonly id: string;
  constructor(api: Api, kind: MusicEntityKind, id: string) {
    this.api = api.sessionClient();
    this.kind = kind;
    this.id = id;
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }
  private accept(record: MusicEntityMetadata) {
    this.publish({
      record,
      draft: Object.fromEntries(
        musicMetadataFields[this.kind].map(({ key }) => [key, String(record.fields[key] ?? "")]),
      ),
      custom: Object.keys(record.overrides),
      conflict: false,
      history: [],
      historyCursor: null,
    });
  }
  async load() {
    if (this.state.loading || this.state.saving) return;
    const generation = this.generation;
    this.publish({ loading: true });
    try {
      const record = await get_music_metadata(this.api, { id: this.id }, { kind: this.kind });
      if (generation === this.generation) this.accept(record);
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
  set(field: string, value: string) {
    if (!musicMetadataFields[this.kind].some(({ key }) => key === field) || this.state.saving)
      return;
    this.publish({
      draft: { ...this.state.draft, [field]: value },
      custom: [...new Set([...this.state.custom, field])],
    });
  }
  reset(field: string) {
    if (!this.state.record || this.state.saving) return;
    this.publish({
      draft: { ...this.state.draft, [field]: String(this.state.record.sourceFields[field] ?? "") },
      custom: this.state.custom.filter((key) => key !== field),
    });
  }
  private overrides(): Record<string, string | number | null> {
    return Object.fromEntries(
      this.state.custom.map((key) => {
        const text = this.state.draft[key]?.trim() ?? "";
        return [key, text === "" ? null : key === "year" ? Number(text) : text];
      }),
    );
  }
  fieldError(key: string) {
    if (!this.state.record) return "";
    const field = musicMetadataFields[this.kind].find((field) => field.key === key);
    if (!field) return "";
    const value = this.state.draft[key]?.trim() ?? "";
    if (field.required && !value) return `Enter a ${field.label.toLowerCase()}.`;
    if (textBytes(value) > 300) return "Shorten this value.";
    if (
      Array.from(value).some(
        (character) =>
          character.charCodeAt(0) < 32 ||
          (character.charCodeAt(0) >= 127 && character.charCodeAt(0) <= 159),
      )
    )
      return "Remove line breaks and control characters.";
    if (key === "year" && value && (!/^[1-9]\d{0,3}$/.test(value) || Number(value) > 9999))
      return "Enter a whole year from 1 to 9999.";
    return "";
  }
  dirty() {
    if (!this.state.record) return false;
    const overrides = this.overrides();
    const previous = this.state.record.overrides;
    return (
      Object.keys(overrides).length !== Object.keys(previous).length ||
      Object.entries(overrides).some(([key, value]) => previous[key] !== value)
    );
  }
  ready() {
    return (
      !!this.state.record &&
      !this.state.loading &&
      !this.state.saving &&
      !this.state.conflict &&
      musicMetadataFields[this.kind].every(({ key }) => !this.fieldError(key)) &&
      this.dirty()
    );
  }
  private async mutate(work: (revision: number) => Promise<MusicEntityMetadata>) {
    if (!this.state.record || this.state.loading || this.state.saving || this.state.conflict)
      return null;
    const generation = this.generation;
    this.publish({ saving: true });
    try {
      const record = await work(this.state.record.revision);
      if (generation !== this.generation) return null;
      this.accept(record);
      return record;
    } catch (error) {
      if (generation !== this.generation) return null;
      if (error instanceof ApiError && error.code === "music_metadata_changed")
        this.publish({ conflict: true });
      throw error;
    } finally {
      if (generation === this.generation) this.publish({ saving: false });
    }
  }
  async save() {
    if (!this.ready()) return null;
    const overrides = this.overrides();
    return this.mutate((revision) =>
      update_music_metadata(
        this.api,
        { id: this.id },
        { revision, overrides },
        { kind: this.kind },
      ),
    );
  }
  async restore(historyId: number) {
    if (this.dirty()) return null;
    if (!this.state.history.some(({ id }) => id === historyId)) return null;
    return this.mutate((revision) =>
      restore_music_metadata(
        this.api,
        { id: this.id },
        { historyId, revision },
        { kind: this.kind },
      ),
    );
  }
  async history(more = false) {
    if (!this.state.record || this.state.historyLoading || this.state.saving || this.state.loading)
      return;
    const generation = this.generation;
    const revision = this.state.record.revision;
    const cursor = more ? this.state.historyCursor : null;
    if (more && !cursor) return;
    this.publish({ historyLoading: true });
    try {
      const page = await list_music_metadata_history(
        this.api,
        { id: this.id },
        cursor ? { kind: this.kind, cursor } : { kind: this.kind },
      );
      if (generation === this.generation && revision === this.state.record?.revision)
        this.publish({ history: page.items, historyCursor: page.nextCursor ?? null });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ historyLoading: false });
    }
  }
  clear() {
    this.generation++;
    this.state = empty();
    this.listeners.forEach((listener) => listener());
  }
}
