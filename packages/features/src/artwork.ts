import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { cachedImage, imageCacheKey } from "./image-cache.ts";

const imageLimit = 2 * 1024 * 1024;
const shownLimit = 200;
const kinds: readonly ArtworkKind[] = ["item", "movie", "series", "release", "artist"];
const shown = new Map<string, string>();
const loading = new Map<string, Promise<string>>();

export type ArtworkImageSource = { fingerprint: string; url: string };

type State = {
  image: ArtworkImageSource | null;
  status: "idle" | "loading" | "ready" | "unavailable";
};

function isJpeg(value: unknown): value is Blob {
  return (
    value instanceof Blob &&
    value.type === "image/jpeg" &&
    value.size > 2 &&
    value.size <= imageLimit
  );
}

async function verifiedJpeg(blob: Blob) {
  if (!isJpeg(blob)) throw new Error("Artwork is unavailable");
  const start = new Uint8Array(await new Response(blob.slice(0, 2)).arrayBuffer());
  if (start[0] !== 0xff || start[1] !== 0xd8) throw new Error("Artwork is unavailable");
  return blob;
}

function remember(key: string, url: string) {
  shown.set(key, url);
  for (const [oldest, address] of shown) {
    if (shown.size <= shownLimit) break;
    shown.delete(oldest);
    URL.revokeObjectURL(address);
  }
}

function artworkKey(api: Api, kind: ArtworkKind, id: string, variant: string, fingerprint: string) {
  const identity = api.identity;
  return [
    api.origin,
    identity?.profile_id,
    identity?.permissions_version,
    identity?.unlocked,
    kind,
    id,
    variant,
    fingerprint,
  ].join("|");
}

function shownUrl(key: string) {
  const known = shown.get(key);
  if (known) {
    shown.delete(key);
    shown.set(key, known);
  }
  return known ?? null;
}

function artworkUrl(
  api: Api,
  key: string,
  kind: ArtworkKind,
  id: string,
  variant: string,
  fingerprint: string,
) {
  const pending = loading.get(key);
  if (pending) return pending;
  const path = `/api/v1/artwork/${encodeURIComponent(kind)}/${encodeURIComponent(id)}?${variant === "backdrop" ? "variant=backdrop&" : ""}fingerprint=${fingerprint}`;
  const request = cachedImage(
    imageCacheKey(api, "artwork", kind, id, variant, fingerprint),
    isJpeg,
    async () => verifiedJpeg(await api.binary(path)),
  )
    .then(verifiedJpeg)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      remember(key, url);
      return url;
    })
    .finally(() => loading.delete(key));
  loading.set(key, request);
  return request;
}

export function withArtwork<T extends { id: string; artwork?: ArtworkRef | null }>(
  entity: T,
  id: string,
  artwork: ArtworkRef | null,
): T {
  if (
    entity.id !== id ||
    (entity.artwork?.fingerprint === artwork?.fingerprint &&
      entity.artwork?.id === artwork?.id &&
      entity.artwork?.kind === artwork?.kind &&
      entity.artwork?.backdrop_fingerprint === artwork?.backdrop_fingerprint)
  )
    return entity;
  return { ...entity, artwork: artwork ?? undefined };
}

export class Artwork {
  private api: Api;
  private generation = 0;
  private state: State = { image: null, status: "idle" };
  private listeners = new Set<() => void>();

  constructor(api: Api) {
    this.api = api.sessionClient();
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(state: State) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    this.generation++;
    this.publish({ image: null, status: "idle" });
  }

  async load(reference: ArtworkRef, variant: "poster" | "backdrop" = "poster") {
    const { kind, id } = reference;
    const fingerprint =
      variant === "backdrop" ? reference.backdrop_fingerprint : reference.fingerprint;
    const generation = ++this.generation;
    if (
      !kinds.includes(kind) ||
      typeof id !== "string" ||
      !id ||
      id.length > 128 ||
      typeof fingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(fingerprint)
    ) {
      this.publish({ image: null, status: "unavailable" });
      return;
    }
    const key = artworkKey(this.api, kind, id, variant, fingerprint);
    const known = shownUrl(key);
    if (known) {
      this.publish({ image: { fingerprint, url: known }, status: "ready" });
      return;
    }
    this.publish({ image: null, status: "loading" });
    try {
      const url = await artworkUrl(this.api, key, kind, id, variant, fingerprint);
      if (generation === this.generation)
        this.publish({ image: { fingerprint, url }, status: "ready" });
    } catch {
      if (generation === this.generation) this.publish({ image: null, status: "unavailable" });
    }
  }
}
