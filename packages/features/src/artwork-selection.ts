import type { ArtworkKind, components, ProviderSearchInput, SearchPage } from "@foxytail/contracts";
import {
  ApiError,
  get_artwork_selection,
  update_artwork_selection,
  refresh_artwork,
  find_titles,
  type Api,
} from "@foxytail/sdk";
import { ProviderTask } from "./provider-task.ts";

type Selection = components["schemas"]["ArtworkSelection"];
type Input = components["schemas"]["ArtworkSelectionInput"];
type Snapshot = {
  selection: Selection | null;
  page: SearchPage | null;
  loading: boolean;
  saving: boolean;
  running: boolean;
  cancelling: boolean;
  searching: boolean;
  cancellingSearch: boolean;
};

export class ArtworkSelection {
  private api: Api;
  private kind: ArtworkKind;
  private id: string;
  private generation = 0;
  private searchGeneration = 0;
  private searchKey = "";
  private listeners = new Set<() => void>();
  private snapshot: Snapshot = {
    selection: null,
    page: null,
    loading: false,
    saving: false,
    running: false,
    cancelling: false,
    searching: false,
    cancellingSearch: false,
  };
  private task: ProviderTask<boolean>;
  private searchTask: ProviderTask<SearchPage>;
  private delay: () => Promise<void>;

  constructor(
    api: Api,
    kind: ArtworkKind,
    id: string,
    delay = () => new Promise<void>((resolve) => setTimeout(resolve, 500)),
  ) {
    this.api = api.sessionClient();
    this.kind = kind;
    this.id = id;
    this.delay = delay;
    this.task = new ProviderTask(
      this.api,
      (operation) => {
        if (
          operation.result?.type !== "artwork_updated" ||
          operation.result.kind !== kind ||
          operation.result.id !== id
        )
          throw new ApiError("invalid_provider_response", 502);
        return true;
      },
      delay,
    );
    this.searchTask = new ProviderTask(
      this.api,
      (operation) => {
        if (operation.result?.type !== "search")
          throw new ApiError("invalid_provider_response", 502);
        return operation.result.page;
      },
      delay,
    );
    this.task.subscribe(() => {
      const task = this.task.getSnapshot();
      this.publish({ running: task.running, cancelling: task.cancelling });
    });
    this.searchTask.subscribe(() => {
      const task = this.searchTask.getSnapshot();
      this.publish({ searching: task.running, cancellingSearch: task.cancelling });
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;
  private publish(next: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    this.generation++;
    this.searchGeneration++;
    this.searchKey = "";
    this.task.clear();
    this.searchTask.clear();
    this.publish({
      selection: null,
      page: null,
      loading: false,
      saving: false,
      running: false,
      cancelling: false,
      searching: false,
      cancellingSearch: false,
    });
  }

  resetSearch() {
    this.searchGeneration++;
    this.searchKey = "";
    this.searchTask.clear();
    this.publish({ page: null });
  }

  private async read(generation: number): Promise<Selection | null> {
    const selection = await get_artwork_selection(this.api, { id: this.id }, { kind: this.kind });
    if (generation !== this.generation) return null;
    if (
      selection.artwork &&
      (selection.artwork.kind !== this.kind || selection.artwork.id !== this.id)
    )
      throw new ApiError("invalid_provider_response", 502);
    this.publish({ selection });
    return selection;
  }

  private async waitForScan(generation: number, selection: Selection | null) {
    while (selection && ["queued", "running"].includes(selection.scan?.state ?? "")) {
      await this.delay();
      if (generation !== this.generation) return null;
      selection = await this.read(generation);
    }
    if (selection?.scan?.state === "failed") throw new ApiError("artwork_scan_failed", 503);
    return selection;
  }

  async load(): Promise<boolean> {
    if (this.snapshot.saving || this.snapshot.loading) return false;
    const generation = ++this.generation;
    this.publish({ loading: true });
    try {
      const selection = await this.read(generation);
      if (!selection) return false;
      this.publish({ loading: false });
      if (selection.pending) {
        this.publish({ saving: true });
        const id = selection.pending.id;
        const applied = await this.task.start(() => Promise.resolve({ id }));
        if (generation !== this.generation || !applied) return false;
        await this.read(generation);
        return true;
      }
      if (
        selection.mode === "local" &&
        ["queued", "running"].includes(selection.scan?.state ?? "")
      ) {
        this.publish({ saving: true });
        await this.waitForScan(generation, selection);
        return generation === this.generation;
      }
      return false;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ loading: false, saving: false });
    }
  }

  async apply(input: Input): Promise<boolean> {
    if (
      this.snapshot.saving ||
      this.snapshot.loading ||
      this.snapshot.running ||
      this.snapshot.searching
    )
      return false;
    const generation = ++this.generation;
    this.publish({ saving: true });
    try {
      if (input.mode === "provider") {
        const applied = await this.task.start(async () => {
          const started = await update_artwork_selection(this.api, { id: this.id }, input, {
            kind: this.kind,
          });
          if (!started.operationId) throw new ApiError("invalid_provider_response", 502);
          return { id: started.operationId };
        });
        if (generation !== this.generation || !applied) return false;
      } else {
        await update_artwork_selection(this.api, { id: this.id }, input, { kind: this.kind });
        if (generation !== this.generation) return false;
      }
      let selection = await this.read(generation);
      if (input.mode === "local") selection = await this.waitForScan(generation, selection);
      return generation === this.generation && selection !== null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ saving: false });
    }
  }

  async refresh(): Promise<boolean> {
    if (this.snapshot.saving || this.snapshot.loading || this.snapshot.running) return false;
    const before = this.snapshot.selection?.refreshedAt ?? null;
    const generation = ++this.generation;
    this.publish({ saving: true });
    try {
      await refresh_artwork(this.api, { id: this.id }, { kind: this.kind });
      for (let attempt = 0; attempt < 60; attempt++) {
        await this.delay();
        if (generation !== this.generation) return false;
        const selection = await this.read(generation);
        if (!selection) return false;
        if ((selection.refreshedAt ?? null) !== before) return true;
      }
      return false;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ saving: false });
    }
  }

  async cancel(): Promise<boolean> {
    const generation = ++this.generation;
    try {
      await this.task.cancel();
      if (generation !== this.generation) return false;
      await this.read(generation);
      return true;
    } finally {
      if (generation === this.generation) this.publish({ saving: false });
    }
  }

  async search(input: ProviderSearchInput) {
    if (this.snapshot.saving || this.snapshot.loading || this.snapshot.searching) return;
    const generation = this.generation;
    const searchGeneration = ++this.searchGeneration;
    const key = JSON.stringify([
      input.integrationId,
      input.kind,
      input.query,
      input.locale,
      input.entity,
    ]);
    const previous =
      key === this.searchKey && input.page === this.snapshot.page?.nextPage
        ? this.snapshot.page
        : null;
    this.searchKey = key;
    if (!previous) this.publish({ page: null });
    const page = await this.searchTask.start(() => find_titles(this.api, input));
    if (generation === this.generation && searchGeneration === this.searchGeneration)
      this.publish({
        page:
          page && previous
            ? {
                ...page,
                items: [
                  ...previous.items,
                  ...page.items.filter(
                    (hit) =>
                      !previous.items.some(
                        (existing) =>
                          existing.provider === hit.provider &&
                          existing.reference.entity === hit.reference.entity &&
                          existing.reference.id === hit.reference.id,
                      ),
                  ),
                ],
              }
            : page,
      });
  }

  async cancelSearch() {
    const generation = this.generation;
    const searchGeneration = ++this.searchGeneration;
    await this.searchTask.cancel();
    if (generation === this.generation && searchGeneration === this.searchGeneration)
      this.publish({ page: null });
  }
}

export function artworkSearchKind(entity: string): ProviderSearchInput["kind"] {
  if (entity === "movie") return "movie";
  if (entity === "tv") return "series";
  if (entity === "media") return "anime";
  return "music";
}

export function artworkEntityLabel(entity: string) {
  return entity === "release" ? "Album edition" : "Release group";
}
