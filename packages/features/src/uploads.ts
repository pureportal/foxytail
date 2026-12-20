import type { Upload, UploadTarget } from "@foxytail/contracts";
import {
  allPages,
  ApiError,
  cancel_upload,
  create_upload,
  set_upload_episode,
  get_upload,
  list_uploads,
  type Api,
  type DocumentRange,
} from "@foxytail/sdk";

export type UploadFile = {
  name: string;
  size: number;
  lastModified: number;
  slice(start: number, end: number): Blob | DocumentRange;
};

export type UploadState =
  | "sending"
  | "waiting"
  | "paused"
  | "queued"
  | "importing"
  | "imported"
  | "needs_attention"
  | "failed"
  | "cancelled";

export type UploadEntry = {
  id: string;
  name: string;
  size: number;
  received: number;
  state: UploadState;
  error: string | null;
  title: string;
  itemId: string | null;
  rate: number;
  attached: boolean;
};

type Remembered = { id: string; name: string; size: number; modified: number; title: string };

export type UploadMemory = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const STORAGE_KEY = "foxytail.uploads";
const RETRIES = 8;
const POLL_MS = 2000;

function remembered(storage: UploadMemory | null): Remembered[] {
  try {
    const value = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? (value as Remembered[]) : [];
  } catch {
    return [];
  }
}

function serverState(upload: Upload): UploadState {
  return upload.state === "receiving" ? "paused" : (upload.state as UploadState);
}

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(() => resolve(), milliseconds));

export class UploadQueue {
  private api: Api;
  private storage: UploadMemory | null;
  private entries: UploadEntry[] = [];
  private files = new Map<string, UploadFile>();
  private titles = new Map<string, string>();
  private listeners = new Set<() => void>();
  private importedListeners = new Set<(entry: UploadEntry) => void>();
  private sending: string | null = null;
  private aborts = new Map<string, AbortController>();
  private polling = false;
  private stopped = false;

  constructor(api: Api, storage: UploadMemory | null) {
    this.api = api;
    this.storage = storage;
    for (const entry of remembered(storage)) this.titles.set(entry.id, entry.title);
  }

  getSnapshot = () => this.entries;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  onImported(listener: (entry: UploadEntry) => void) {
    this.importedListeners.add(listener);
    return () => {
      this.importedListeners.delete(listener);
    };
  }

  stop() {
    this.stopped = true;
    for (const abort of this.aborts.values()) abort.abort();
  }

  private publish() {
    this.entries = [...this.entries];
    for (const listener of this.listeners) listener();
  }

  private update(id: string, change: Partial<UploadEntry>) {
    const previous = this.entries.find((entry) => entry.id === id);
    this.entries = this.entries.map((entry) => (entry.id === id ? { ...entry, ...change } : entry));
    const current = this.entries.find((entry) => entry.id === id);
    for (const listener of this.listeners) listener();
    if (current?.state === "imported" && previous?.state !== "imported")
      for (const listener of this.importedListeners) listener(current);
  }

  private remember() {
    const pending = this.entries
      .filter((entry) => ["sending", "waiting", "paused"].includes(entry.state))
      .map((entry) => {
        const file = this.files.get(entry.id);
        return {
          id: entry.id,
          name: entry.name,
          size: entry.size,
          modified: file?.lastModified ?? 0,
          title: entry.title,
        };
      });
    this.storage?.setItem(STORAGE_KEY, JSON.stringify(pending));
  }

  private entry(upload: Upload, title: string, attached: boolean): UploadEntry {
    return {
      id: upload.id,
      name: upload.name,
      size: upload.size,
      received: upload.received,
      state: attached && upload.state === "receiving" ? "waiting" : serverState(upload),
      error: upload.errorCode ?? null,
      title,
      itemId: upload.itemId ?? null,
      rate: 0,
      attached,
    };
  }

  async sync() {
    const uploads = await allPages((query) => list_uploads(this.api, query));
    const known = new Map(this.entries.map((entry) => [entry.id, entry]));
    this.entries = uploads
      .filter((upload) => upload.state !== "cancelled")
      .map((upload) => {
        const current = known.get(upload.id);
        if (current && ["sending", "waiting"].includes(current.state)) return current;
        return this.entry(
          upload,
          current?.title ?? this.titles.get(upload.id) ?? upload.name,
          this.files.has(upload.id),
        );
      });
    this.publish();
    this.watch();
  }

  async add(file: UploadFile, target: UploadTarget, title: string) {
    const upload = await create_upload(this.api, { name: file.name, size: file.size, target });
    this.files.set(upload.id, file);
    this.titles.set(upload.id, title);
    this.entries = [this.entry(upload, title, true), ...this.entries];
    this.remember();
    this.publish();
    void this.pump();
  }

  attach(id: string, file: UploadFile) {
    const entry = this.entries.find((candidate) => candidate.id === id);
    if (!entry || entry.state !== "paused") return false;
    if (file.name !== entry.name || file.size !== entry.size) return false;
    this.files.set(id, file);
    this.update(id, { state: "waiting", attached: true, error: null });
    void this.pump();
    return true;
  }

  retry(id: string) {
    if (!this.files.has(id)) return;
    this.update(id, { state: "waiting", error: null });
    void this.pump();
  }

  async cancel(id: string) {
    this.aborts.get(id)?.abort();
    await cancel_upload(this.api, { id });
    this.files.delete(id);
    this.entries = this.entries.filter((entry) => entry.id !== id);
    this.remember();
    this.publish();
  }

  dismiss(id: string) {
    this.entries = this.entries.filter((entry) => entry.id !== id);
    this.publish();
  }

  async answer(id: string, season: number, episode: number) {
    const upload = await set_upload_episode(this.api, { id }, { season, episode });
    this.update(id, { state: serverState(upload), error: null });
    this.watch();
  }

  private async pump() {
    if (this.sending || this.stopped) return;
    const next = this.entries.find(
      (entry) => entry.state === "waiting" && this.files.has(entry.id),
    );
    if (!next) return;
    this.sending = next.id;
    try {
      await this.send(next.id);
    } finally {
      this.sending = null;
      this.remember();
    }
    void this.pump();
  }

  private async send(id: string) {
    const file = this.files.get(id)!;
    const abort = new AbortController();
    this.aborts.set(id, abort);
    let upload = await get_upload(this.api, { id });
    let offset = upload.received;
    let failures = 0;
    this.update(id, { state: "sending", received: offset });
    while (offset < file.size && !abort.signal.aborted) {
      const started = Date.now();
      const end = Math.min(file.size, offset + upload.chunkBytes);
      try {
        upload = await this.api.sendBytes<Upload>(
          `/api/v1/uploads/${encodeURIComponent(id)}/content?offset=${offset}`,
          file.slice(offset, end),
          abort.signal,
        );
        const seconds = Math.max((Date.now() - started) / 1000, 0.001);
        const current = this.entries.find((entry) => entry.id === id);
        const rate = (end - offset) / seconds;
        offset = upload.received;
        failures = 0;
        this.update(id, {
          received: offset,
          rate: current?.rate ? current.rate * 0.7 + rate * 0.3 : rate,
          state: offset < file.size ? "sending" : serverState(upload),
        });
      } catch (error) {
        if (abort.signal.aborted) return;
        if (error instanceof ApiError && error.code === "upload_offset_mismatch") {
          upload = await get_upload(this.api, { id });
          offset = upload.received;
          continue;
        }
        if (error instanceof ApiError && error.status < 500 && error.status !== 408) {
          this.update(id, { state: "failed", error: error.code });
          return;
        }
        failures += 1;
        if (failures > RETRIES) {
          this.update(id, { state: "paused", error: "connection_lost", rate: 0 });
          return;
        }
        this.update(id, { error: "connection_retrying", rate: 0 });
        await wait(Math.min(30000, 1000 * 2 ** (failures - 1)));
      }
    }
    this.aborts.delete(id);
    this.files.delete(id);
    this.update(id, { error: null });
    this.watch();
  }

  private watch() {
    if (this.polling || this.stopped) return;
    this.polling = true;
    void (async () => {
      try {
        while (!this.stopped) {
          const open = this.entries.filter((entry) =>
            ["queued", "importing"].includes(entry.state),
          );
          if (!open.length) return;
          await wait(POLL_MS);
          for (const entry of open) {
            const upload = await get_upload(this.api, { id: entry.id }).catch(() => null);
            if (!upload) continue;
            this.update(entry.id, {
              state: serverState(upload),
              error: upload.errorCode ?? null,
              itemId: upload.itemId ?? null,
            });
          }
        }
      } finally {
        this.polling = false;
      }
    })();
  }
}

export function uploadProgress(entry: UploadEntry) {
  return entry.size ? Math.min(1, entry.received / entry.size) : 0;
}

export function uploadRemaining(entry: UploadEntry) {
  if (entry.state !== "sending" || entry.rate <= 0) return null;
  return Math.max(0, Math.round((entry.size - entry.received) / entry.rate));
}
