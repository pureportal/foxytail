import type { EpisodeCoordinates, ImportReview } from "@foxytail/contracts";
import { acquisition_import_review, integrations_action, type Api } from "@foxytail/sdk";

export type ImportFileDraft = {
  index: number;
  selected: boolean;
  season: string;
  episodes: string;
  members: (EpisodeCoordinates & { selected: boolean })[] | null;
};

type Snapshot = {
  review: ImportReview | null;
  files: ImportFileDraft[];
  confirmed: boolean;
  busy: boolean;
};

export class AcquisitionImport {
  private api: Api;
  private integration: string;
  private download: string;
  private generation = 0;
  private listeners = new Set<() => void>();
  private snapshot: Snapshot = { review: null, files: [], confirmed: false, busy: false };

  constructor(api: Api, integration: string, download: string) {
    this.api = api;
    this.integration = integration;
    this.download = download;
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

  clear() {
    this.generation++;
    this.publish({ review: null, files: [], confirmed: false, busy: false });
  }

  async load() {
    const generation = ++this.generation;
    this.publish({ review: null, files: [], confirmed: false, busy: true });
    try {
      const review = await acquisition_import_review(this.api, {
        id: this.integration,
        nzo_id: this.download,
      });
      if (generation !== this.generation) return null;
      this.publish({
        review,
        files: review.files.map((file) => {
          const numbering = file.numbering_hint ?? file.claims;
          return {
            index: file.file_index,
            selected: true,
            season: String(
              numbering.season ?? ("season" in review.scope ? review.scope.season : ""),
            ),
            episodes: (review.episode_numbering === "absolute"
              ? numbering.absolute_episodes
              : numbering.episodes
            ).join(","),
            members:
              review.episode_numbering === "season" &&
              file.episode_members &&
              new Set(file.episode_members.map((member) => member.season)).size > 1
                ? file.episode_members.map((member) => ({ ...member, selected: true }))
                : null,
          };
        }),
      });
      return review;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    } finally {
      if (generation === this.generation) this.publish({ busy: false });
    }
  }

  edit(index: number, value: Partial<Omit<ImportFileDraft, "index">>) {
    if (this.snapshot.busy) return;
    this.publish({
      confirmed: false,
      files: this.snapshot.files.map((file) =>
        file.index === index ? { ...file, ...value } : file,
      ),
    });
  }

  confirm(value: boolean) {
    if (!this.snapshot.busy) this.publish({ confirmed: value });
  }

  async reinspect() {
    if (this.snapshot.busy || !this.snapshot.review?.can_reinspect) return false;
    const generation = this.generation;
    this.publish({ busy: true });
    try {
      await integrations_action(
        this.api,
        { id: this.integration },
        { action: "reinspect", nzo_id: this.download },
      );
      if (generation !== this.generation) return false;
      this.publish({ review: null, files: [], confirmed: false });
      return true;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ busy: false });
    }
  }

  async submit(library: string) {
    const { review, files, confirmed, busy } = this.snapshot;
    if (busy) return false;
    if (!review || !library || !confirmed)
      throw new Error("Confirm the identity and coverage first.");
    if (library !== review.library_id) throw new Error("Use the reviewed import library.");
    const selected = files.filter((file) => file.selected);
    if (!selected.length) throw new Error("Select at least one file to import.");
    const coverage = new Set<string>();
    const choices = selected.map((file) => {
      if (!review.episode_numbering) return { file_index: file.index, season: null, episodes: [] };
      if (file.members) {
        const members = file.members
          .filter((member) => member.selected)
          .map(({ selected: _, ...member }) => member);
        if (!members.length) throw new Error("Select at least one episode for each selected file.");
        for (const member of members) {
          const key = `${member.season}:${member.number}`;
          if (coverage.has(key)) throw new Error("Select each episode only once.");
          coverage.add(key);
        }
        return { file_index: file.index, season: null, episodes: [], members };
      }
      const season = review.episode_numbering === "season" ? Number(file.season) : null;
      if (season != null && (!/^\d{1,4}$/.test(file.season) || season > 1000))
        throw new Error("Enter a season from 0 to 1,000.");
      if (!/^[1-9][0-9]{0,4}(\s*,\s*[1-9][0-9]{0,4})*$/.test(file.episodes.trim()))
        throw new Error("Enter episode numbers separated by commas.");
      const episodes = file.episodes.split(",").map((number) => Number(number.trim()));
      for (const episode of episodes) {
        if (episode > 10000) throw new Error("Use episode numbers from 1 to 10,000.");
        const key = `${season}:${episode}`;
        if (coverage.has(key)) throw new Error("Select each episode only once.");
        coverage.add(key);
      }
      return { file_index: file.index, season, episodes };
    });
    const generation = this.generation;
    this.publish({ busy: true });
    try {
      await integrations_action(
        this.api,
        { id: this.integration },
        {
          action: "import",
          nzo_id: this.download,
          library_id: library,
          confirmation: {
            manifest_hash: review.manifest_hash,
            identity_confirmed: true,
            files: choices,
          },
        },
      );
      if (generation !== this.generation) return false;
      this.publish({ review: null, files: [], confirmed: false });
      return true;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ busy: false });
    }
  }
}
