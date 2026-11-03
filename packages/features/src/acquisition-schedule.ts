import type { SearchMonitor } from "@foxytail/contracts";
import {
  ApiError,
  request_search_monitor,
  request_search_monitor_update,
  type Api,
} from "@foxytail/sdk";
import { releasePolicy, releasePolicyDraft, type ReleasePolicyDraft } from "./release-policy.ts";

export type AcquisitionScheduleDraft = {
  profile: string;
  indexer: string;
  policy: ReleasePolicyDraft;
  repeat: boolean;
  interval: string;
  start: string;
  automatic: boolean;
  downloader: string;
  library: string;
  folder: string;
  category: string;
};

function draft(monitor: SearchMonitor | null, indexer: string): AcquisitionScheduleDraft {
  return {
    profile: monitor?.decision_profile_id ?? "",
    indexer: monitor?.indexer_id ?? indexer,
    policy: releasePolicyDraft(monitor?.policy),
    repeat: monitor?.enabled ?? false,
    interval: String((monitor?.interval_seconds ?? 3600) / 60),
    start: monitor && Date.parse(monitor.next_search_at) > Date.now() ? monitor.next_search_at : "",
    automatic: !!(monitor?.enabled && monitor.automatic),
    downloader: monitor?.automatic?.downloader_id ?? "",
    library: monitor?.automatic?.library_id ?? "",
    folder: monitor?.automatic?.folder_id ?? "",
    category: monitor?.automatic?.category ?? "",
  };
}

type Snapshot = {
  monitor: SearchMonitor | null;
  draft: AcquisitionScheduleDraft;
  loaded: boolean;
  loading: boolean;
  saving: boolean;
  conflict: boolean;
};

export class AcquisitionSchedule {
  private generation = 0;
  private refreshing = false;
  private listeners = new Set<() => void>();
  private api: Api;
  private request: string;
  private snapshot: Snapshot = {
    monitor: null,
    draft: draft(null, ""),
    loaded: false,
    loading: false,
    saving: false,
    conflict: false,
  };

  constructor(api: Api, request: string) {
    this.api = api;
    this.request = request;
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private publish(value: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...value };
    for (const listener of this.listeners) listener();
  }

  accept(monitor: SearchMonitor | null, indexer: string) {
    this.generation++;
    this.refreshing = false;
    this.publish({
      monitor,
      draft: draft(monitor, indexer),
      loaded: true,
      loading: false,
      saving: false,
      conflict: false,
    });
  }
  clear() {
    this.generation++;
    this.refreshing = false;
    this.publish({
      monitor: null,
      draft: draft(null, ""),
      loaded: false,
      loading: false,
      saving: false,
      conflict: false,
    });
  }
  edit(value: Partial<AcquisitionScheduleDraft>) {
    if (this.snapshot.loading || this.snapshot.saving || !this.snapshot.loaded) return;
    const draft = { ...this.snapshot.draft, ...value };
    if (!draft.repeat) {
      draft.automatic = false;
      draft.start = "";
    }
    this.publish({ draft });
  }
  async reload(keepChanges = false) {
    if (this.snapshot.loading || this.snapshot.saving) return false;
    const generation = this.generation;
    this.publish({ loading: true });
    try {
      const monitor = await request_search_monitor(this.api, { id: this.request });
      if (generation !== this.generation) return false;
      this.publish({
        monitor,
        loaded: true,
        conflict: false,
        ...(!keepChanges ? { draft: draft(monitor, this.snapshot.draft.indexer) } : {}),
      });
      return true;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
  async refreshStatus() {
    const { monitor, loaded, loading, saving, conflict } = this.snapshot;
    if (!loaded || !monitor?.enabled || loading || saving || conflict || this.refreshing) return;
    const generation = this.generation;
    this.refreshing = true;
    try {
      const saved = await request_search_monitor(this.api, { id: this.request });
      if (
        generation !== this.generation ||
        this.snapshot.saving ||
        this.snapshot.loading ||
        this.snapshot.monitor?.generation !== monitor.generation
      )
        return;
      if (saved?.generation !== monitor.generation) this.publish({ conflict: true });
      else this.publish({ monitor: saved });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.refreshing = false;
    }
  }
  async save() {
    const { loaded, loading, saving, conflict, draft, monitor } = this.snapshot;
    if (!loaded || loading || saving) return false;
    if (conflict) throw new Error("Resolve the saved schedule change first.");
    if (!draft.indexer) throw new Error("Choose an indexer.");
    if (
      !/^\d{1,4}$/.test(draft.interval) ||
      Number(draft.interval) < 5 ||
      Number(draft.interval) > 1440
    )
      throw new Error("Enter a search interval from 5 to 1,440 minutes.");
    if (draft.repeat && draft.start && !Number.isFinite(Date.parse(draft.start)))
      throw new Error("Enter a valid start time.");
    if (draft.automatic && (!draft.downloader || !draft.library))
      throw new Error("Choose a downloader and an import library.");
    const categoryBytes = Array.from(draft.category).reduce((bytes, character) => {
      const code = character.codePointAt(0)!;
      return bytes + (code <= 127 ? 1 : code <= 2047 ? 2 : code <= 65535 ? 3 : 4);
    }, 0);
    if (draft.automatic && (categoryBytes > 128 || /[\p{Cc}\p{Cs}]/u.test(draft.category)))
      throw new Error("Use a category of at most 128 bytes without control characters.");
    const input = {
      generation: monitor?.generation ?? null,
      indexer_id: draft.indexer,
      policy: releasePolicy(draft.policy),
      decision_profile_id: draft.profile || null,
      enabled: draft.repeat,
      interval_seconds: Number(draft.interval) * 60,
      next_search_at: draft.repeat && draft.start ? new Date(draft.start).toISOString() : null,
      automatic: draft.automatic
        ? {
            downloader_id: draft.downloader,
            library_id: draft.library,
            folder_id: draft.folder || null,
            category: draft.category,
          }
        : null,
    };
    const generation = this.generation;
    this.publish({ saving: true });
    try {
      const saved = await request_search_monitor_update(this.api, { id: this.request }, input);
      if (generation !== this.generation) return false;
      this.publish({ monitor: saved });
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      if (error instanceof ApiError && error.code === "search_monitor_changed")
        this.publish({ conflict: true });
      throw error;
    } finally {
      if (generation === this.generation) this.publish({ saving: false });
    }
  }
}
