import type {
  Item,
  MusicArtist,
  MusicArtistPage,
  MusicCredit,
  MusicFacets,
  MusicRelease,
  MusicReleasePage,
  MusicReleaseDetail,
  MusicTrack,
  MusicTrackPage,
  ArtworkRef,
} from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { withArtwork } from "./artwork.ts";

export type MusicBrowse = {
  artist: MusicArtist | null;
  genre: string;
  label: string;
  year: number | null;
};

export const allMusic: MusicBrowse = { artist: null, genre: "", label: "", year: null };

interface LibraryState extends MusicBrowse {
  artists: MusicArtist[];
  releases: MusicRelease[];
  genres: MusicFacets["genres"];
  selected: MusicReleaseDetail | null;
  related: MusicRelease[];
  tracks: MusicTrack[];
  artistCursor: string | null;
  releaseCursor: string | null;
  trackCursor: string | null;
  loading: boolean;
}

export function creditNames(credits: readonly MusicCredit[]) {
  return credits.map((credit) => `${credit.name}${credit.joinphrase}`).join("");
}

export function releaseCredits(credits: readonly MusicCredit[]) {
  const albumArtists = credits.filter((credit) => credit.role === "album_artist");
  return albumArtists.length ? albumArtists : credits.filter((credit) => credit.role === "artist");
}

export const musicRoleLabels: Record<MusicCredit["role"], string> = {
  artist: "Artist",
  album_artist: "Album artist",
  composer: "Composer",
  performer: "Performer",
  conductor: "Conductor",
  producer: "Producer",
};

export function trackSeconds(item: Item) {
  const seconds = Number(item.metadata.duration);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

export function trackDuration(seconds: number | null) {
  if (seconds === null) return null;
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

export function albumDuration(tracks: readonly MusicTrack[]) {
  const seconds = tracks.reduce((sum, track) => sum + (trackSeconds(track.item) ?? 0), 0);
  if (seconds < 60) return null;
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

function musicBrowsePath(
  browse: Omit<MusicBrowse, "artist"> & { artist: Pick<MusicArtist, "id"> | null },
  extra: Record<string, string> = {},
) {
  const params = new URLSearchParams();
  if (browse.artist) params.set("artist_id", browse.artist.id);
  if (browse.genre) params.set("genre", browse.genre);
  if (browse.label) params.set("label", browse.label);
  if (browse.year !== null) params.set("year", String(browse.year));
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  const query = params.toString();
  return `/api/v1/music/releases${query ? `?${query}` : ""}`;
}

const RELATED_LIMIT = 13;

const emptyState = (): LibraryState => ({
  ...allMusic,
  artists: [],
  releases: [],
  genres: [],
  selected: null,
  related: [],
  tracks: [],
  artistCursor: null,
  releaseCursor: null,
  trackCursor: null,
  loading: false,
});

export class MusicLibrary {
  private state: LibraryState = emptyState();
  private generation = 0;
  private pending = 0;
  private artistCursors = new Set<string>();
  private releaseCursors = new Set<string>();
  private trackCursors = new Set<string>();
  private listeners = new Set<() => void>();
  private api: Api;
  constructor(api: Api) {
    this.api = api;
  }
  getSnapshot = () => this.state;
  private browsing(): MusicBrowse {
    const { artist, genre, label, year } = this.state;
    return { artist, genre, label, year };
  }
  async reloadMetadata() {
    const generation = this.generation;
    const artistId = this.state.artist?.id;
    const releaseId = this.state.selected?.release.id;
    const browse = this.browsing();
    await this.load(async () => {
      const [artists, releases, artist, selected] = await Promise.all([
        this.api.request<MusicArtistPage>("/api/v1/music/artists"),
        this.api.request<MusicReleasePage>(musicBrowsePath(browse)),
        artistId
          ? this.api.request<MusicArtist>(`/api/v1/music/artists/${encodeURIComponent(artistId)}`)
          : null,
        releaseId
          ? this.api.request<MusicReleaseDetail>(
              `/api/v1/music/releases/${encodeURIComponent(releaseId)}`,
            )
          : null,
      ]);
      if (generation !== this.generation) return;
      this.artistCursors.clear();
      this.releaseCursors.clear();
      this.publish({
        artists: artists.items,
        releases: releases.items,
        artist,
        selected,
        artistCursor: this.cursor(artists.next_cursor, this.artistCursors),
        releaseCursor: this.cursor(releases.next_cursor, this.releaseCursors),
      });
    });
  }
  updateArtwork(kind: "artist" | "release", id: string, artwork: ArtworkRef | null) {
    if (kind === "artist")
      this.publish({
        artists: this.state.artists.map((artist) => withArtwork(artist, id, artwork)),
        artist: this.state.artist ? withArtwork(this.state.artist, id, artwork) : null,
      });
    else
      this.publish({
        releases: this.state.releases.map((release) => withArtwork(release, id, artwork)),
        related: this.state.related.map((release) => withArtwork(release, id, artwork)),
        selected: this.state.selected
          ? {
              ...this.state.selected,
              release: withArtwork(this.state.selected.release, id, artwork),
            }
          : null,
      });
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(change: Partial<LibraryState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }
  private async load(work: () => Promise<void>) {
    const generation = this.generation;
    this.pending++;
    this.publish({ loading: true });
    try {
      await work();
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) {
        this.pending--;
        this.publish({ loading: this.pending > 0 });
      }
    }
  }
  private cursor(value: string | null | undefined, seen: Set<string>) {
    if (value == null) return null;
    if (typeof value !== "string" || !value || value.length > 1024 || seen.has(value))
      throw new Error("Music could not be loaded. Refresh music and try again.");
    seen.add(value);
    return value;
  }
  clear() {
    this.generation++;
    this.pending = 0;
    this.artistCursors.clear();
    this.releaseCursors.clear();
    this.trackCursors.clear();
    this.state = emptyState();
    this.listeners.forEach((listener) => listener());
  }
  refresh() {
    const generation = ++this.generation;
    this.pending = 0;
    this.artistCursors.clear();
    this.releaseCursors.clear();
    this.trackCursors.clear();
    this.publish({ ...emptyState(), loading: this.state.loading });
    return this.load(async () => {
      const [artists, releases, facets] = await Promise.all([
        this.api.request<MusicArtistPage>("/api/v1/music/artists"),
        this.api.request<MusicReleasePage>("/api/v1/music/releases"),
        this.api.request<MusicFacets>("/api/v1/music/facets"),
      ]);
      if (generation === this.generation)
        this.publish({
          artists: artists.items,
          releases: releases.items,
          genres: facets.genres,
          artistCursor: this.cursor(artists.next_cursor, this.artistCursors),
          releaseCursor: this.cursor(releases.next_cursor, this.releaseCursors),
        });
    });
  }
  browse(change: Partial<MusicBrowse>) {
    const generation = ++this.generation;
    this.pending = 0;
    this.releaseCursors.clear();
    this.trackCursors.clear();
    const browse = { ...this.browsing(), ...change };
    this.publish({
      ...browse,
      selected: null,
      related: [],
      releases: [],
      tracks: [],
      releaseCursor: null,
      trackCursor: null,
    });
    return this.load(async () => {
      const releases = await this.api.request<MusicReleasePage>(musicBrowsePath(browse));
      if (generation === this.generation)
        this.publish({
          releases: releases.items,
          releaseCursor: this.cursor(releases.next_cursor, this.releaseCursors),
        });
    });
  }
  async openArtist(id: string) {
    const known = this.state.artists.find((artist) => artist.id === id);
    const artist =
      known ??
      (await this.api.request<MusicArtist>(`/api/v1/music/artists/${encodeURIComponent(id)}`));
    await this.browse({ ...allMusic, artist });
  }
  selectRelease(id: string) {
    const generation = ++this.generation;
    this.pending = 0;
    this.trackCursors.clear();
    this.publish({ selected: null, related: [], tracks: [], trackCursor: null });
    return this.load(async () => {
      const [selected, tracks] = await Promise.all([
        this.api.request<MusicReleaseDetail>(`/api/v1/music/releases/${encodeURIComponent(id)}`),
        this.api.request<MusicTrackPage>(`/api/v1/music/releases/${encodeURIComponent(id)}/tracks`),
      ]);
      if (generation !== this.generation) return;
      this.publish({
        selected,
        tracks: tracks.items,
        trackCursor: this.cursor(tracks.next_cursor, this.trackCursors),
      });
      const artist = releaseCredits(selected.release.artists)[0];
      if (!artist) return;
      const related = await this.api.request<MusicReleasePage>(
        musicBrowsePath(
          { ...allMusic, artist: { id: artist.artist_id } },
          { limit: String(RELATED_LIMIT) },
        ),
      );
      if (generation === this.generation)
        this.publish({
          related: related.items.filter((release) => release.id !== id).slice(0, RELATED_LIMIT - 1),
        });
    });
  }
  closeRelease() {
    this.generation++;
    this.pending = 0;
    this.trackCursors.clear();
    this.publish({ selected: null, related: [], tracks: [], trackCursor: null, loading: false });
  }
  moreArtists() {
    if (this.state.loading || !this.state.artistCursor) return Promise.resolve();
    const cursor = this.state.artistCursor;
    const generation = this.generation;
    return this.load(async () => {
      const result = await this.api.request<MusicArtistPage>(
        `/api/v1/music/artists?cursor=${encodeURIComponent(cursor)}`,
      );
      if (generation === this.generation)
        this.publish({
          artists: [...this.state.artists, ...result.items],
          artistCursor: this.cursor(result.next_cursor, this.artistCursors),
        });
    });
  }
  moreReleases() {
    if (this.state.loading || !this.state.releaseCursor) return Promise.resolve();
    const cursor = this.state.releaseCursor;
    const browse = this.browsing();
    const generation = this.generation;
    return this.load(async () => {
      const result = await this.api.request<MusicReleasePage>(musicBrowsePath(browse, { cursor }));
      if (generation === this.generation)
        this.publish({
          releases: [...this.state.releases, ...result.items],
          releaseCursor: this.cursor(result.next_cursor, this.releaseCursors),
        });
    });
  }
  moreTracks() {
    if (this.state.loading || !this.state.trackCursor || !this.state.selected)
      return Promise.resolve();
    const cursor = this.state.trackCursor;
    const selected = this.state.selected;
    const generation = this.generation;
    return this.load(async () => {
      const result: MusicTrackPage = await this.api.request<MusicTrackPage>(
        `/api/v1/music/releases/${encodeURIComponent(selected.release.id)}/tracks?cursor=${encodeURIComponent(cursor)}`,
      );
      if (generation === this.generation)
        this.publish({
          tracks: [...this.state.tracks, ...result.items],
          trackCursor: this.cursor(result.next_cursor, this.trackCursors),
        });
    });
  }
  albumItems() {
    const selected = this.state.selected;
    if (!selected) return Promise.reject(new Error("Choose an album."));
    return this.releaseItems(selected.release.id);
  }
  async releaseItems(release: string) {
    const generation = this.generation;
    const items: MusicTrack[] = [];
    const cursors = new Set<string>();
    let cursor: string | null = null;
    do {
      const result: MusicTrackPage = await this.api.request<MusicTrackPage>(
        `/api/v1/music/releases/${encodeURIComponent(release)}/tracks?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      if (generation !== this.generation) throw new Error("The selected album changed.");
      items.push(...result.items);
      if (items.length > 10000) throw new Error("This album exceeds the queue limit.");
      cursor = result.next_cursor ?? null;
      if (cursor && cursors.has(cursor))
        throw new Error("The album could not be loaded. Refresh music and try again.");
      if (cursor) cursors.add(cursor);
    } while (cursor);
    return items.map((track) => track.item.id);
  }
}
