import type { Artwork as ArtworkAsset, ArtworkRef } from "@foxytail/contracts";
import { artwork_get, type Api } from "@foxytail/sdk";
import { cachedImage, imageCacheKey } from "./image-cache.ts";

const artworkBounds = {
  poster: { width: 512, height: 768 },
  backdrop: { width: 1920, height: 1080 },
} as const;
const dataUrlLimit = "data:image/jpeg;base64,".length + Math.ceil((2 * 1024 * 1024) / 3) * 4;

type State = {
  image: ArtworkAsset | null;
  status: "idle" | "loading" | "ready" | "unavailable";
};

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
    this.publish({ image: null, status: "loading" });
    try {
      if (
        !["item", "movie", "series", "release", "artist"].includes(kind) ||
        typeof id !== "string" ||
        !id ||
        id.length > 128 ||
        typeof fingerprint !== "string" ||
        !/^[a-f0-9]{64}$/.test(fingerprint)
      ) {
        this.publish({ image: null, status: "unavailable" });
        return;
      }
      const image = await cachedImage(
        imageCacheKey(this.api, "artwork", kind, id, variant, fingerprint),
        (value): value is ArtworkAsset =>
          typeof value === "object" &&
          value !== null &&
          (value as ArtworkAsset).fingerprint === fingerprint &&
          typeof (value as ArtworkAsset).data_url === "string",
        () => artwork_get(this.api, { kind, id }, variant === "backdrop" ? { variant } : undefined),
      );
      if (generation !== this.generation) return;
      const bounds = artworkBounds[variant];
      if (
        !image ||
        image.fingerprint !== fingerprint ||
        !/^[a-f0-9]{64}$/.test(image.fingerprint) ||
        !Number.isInteger(image.width) ||
        !Number.isInteger(image.height) ||
        image.width < 1 ||
        image.width > bounds.width ||
        image.height < 1 ||
        image.height > bounds.height ||
        image.data_url.length > dataUrlLimit ||
        !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image.data_url)
      ) {
        this.publish({ image: null, status: "unavailable" });
        return;
      }
      this.publish({ image, status: "ready" });
    } catch {
      if (generation === this.generation) this.publish({ image: null, status: "unavailable" });
    }
  }
}
