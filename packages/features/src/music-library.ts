import type {
  MusicArtist,
  MusicArtistPage,
  MusicRelease,
  MusicReleasePage,
  MusicReleaseDetail,
  MusicTrack,
  MusicTrackPage,
  ArtworkRef,
} from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { withArtwork } from "./artwork.ts";

interface LibraryState {
  artists: MusicArtist[];
  releases: MusicRelease[];
  artist: MusicArtist | null;
  selected: MusicReleaseDetail | null;
  tracks: MusicTrack[];
  artistCursor: string | null;
  releaseCursor: string | null;
  trackCursor: string | null;
  loading: boolean;
}

export class MusicLibrary {
  private state: LibraryState = {
    artists: [],
    releases: [],
    artist: null,
    selected: null,
    tracks: [],
    artistCursor: null,
    releaseCursor: null,
    trackCursor: null,
    loading: false,
  };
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
  async reloadMetadata() {
    const generation = this.generation;
    const artistId = this.state.artist?.id;
    const releaseId = this.state.selected?.release.id;
    await this.load(async () => {
      const [artists, releases, artist, selected] = await Promise.all([
        this.api.request<MusicArtistPage>("/api/v1/music/artists"),
        this.api.request<MusicReleasePage>(
          `/api/v1/music/releases${artistId ? `?artist_id=${encodeURIComponent(artistId)}` : ""}`,
        ),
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
    this.publish({
      loading: false,
      artists: [],
      releases: [],
      artist: null,
      selected: null,
      tracks: [],
      artistCursor: null,
      releaseCursor: null,
      trackCursor: null,
    });
  }
  refresh() {
    const generation = ++this.generation;
    this.pending = 0;
    this.artistCursors.clear();
    this.releaseCursors.clear();
    this.trackCursors.clear();
    this.publish({
      artists: [],
      releases: [],
      selected: null,
      artist: null,
      tracks: [],
      artistCursor: null,
      releaseCursor: null,
      trackCursor: null,
    });
    return this.load(async () => {
      const [artists, releases] = await Promise.all([
        this.api.request<MusicArtistPage>("/api/v1/music/artists"),
        this.api.request<MusicReleasePage>("/api/v1/music/releases"),
      ]);
      if (generation === this.generation)
        this.publish({
          artists: artists.items,
          releases: releases.items,
          artistCursor: this.cursor(artists.next_cursor, this.artistCursors),
          releaseCursor: this.cursor(releases.next_cursor, this.releaseCursors),
        });
    });
  }
  selectArtist(artist: MusicArtist | null) {
    const generation = ++this.generation;
    this.pending = 0;
    this.releaseCursors.clear();
    this.trackCursors.clear();
    this.publish({
      artist,
      selected: null,
      releases: [],
      tracks: [],
      releaseCursor: null,
      trackCursor: null,
    });
    return this.load(async () => {
      const releases = await this.api.request<MusicReleasePage>(
        `/api/v1/music/releases${artist ? `?artist_id=${encodeURIComponent(artist.id)}` : ""}`,
      );
      if (generation === this.generation)
        this.publish({
          releases: releases.items,
          releaseCursor: this.cursor(releases.next_cursor, this.releaseCursors),
        });
    });
  }
  selectRelease(id: string) {
    const generation = ++this.generation;
    this.pending = 0;
    this.trackCursors.clear();
    this.publish({ selected: null, tracks: [], trackCursor: null });
    return this.load(async () => {
      const [selected, tracks] = await Promise.all([
        this.api.request<MusicReleaseDetail>(`/api/v1/music/releases/${encodeURIComponent(id)}`),
        this.api.request<MusicTrackPage>(`/api/v1/music/releases/${encodeURIComponent(id)}/tracks`),
      ]);
      if (generation === this.generation)
        this.publish({
          selected,
          tracks: tracks.items,
          trackCursor: this.cursor(tracks.next_cursor, this.trackCursors),
        });
    });
  }
  closeRelease() {
    this.generation++;
    this.pending = 0;
    this.trackCursors.clear();
    this.publish({ selected: null, tracks: [], trackCursor: null, loading: false });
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
    const artist = this.state.artist;
    const generation = this.generation;
    return this.load(async () => {
      const result = await this.api.request<MusicReleasePage>(
        `/api/v1/music/releases?cursor=${encodeURIComponent(cursor)}${artist ? `&artist_id=${encodeURIComponent(artist.id)}` : ""}`,
      );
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
  async albumItems() {
    const selected = this.state.selected;
    if (!selected) throw new Error("Choose an album.");
    const generation = this.generation;
    const items: MusicTrack[] = [];
    const cursors = new Set<string>();
    let cursor: string | null = null;
    do {
      const result: MusicTrackPage = await this.api.request<MusicTrackPage>(
        `/api/v1/music/releases/${encodeURIComponent(selected.release.id)}/tracks?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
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
