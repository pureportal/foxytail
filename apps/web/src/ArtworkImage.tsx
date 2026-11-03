import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Artwork } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";

export function ArtworkImage({
  api,
  artwork,
  square = false,
  variant = "poster",
}: {
  api: Api;
  artwork: ArtworkRef;
  square?: boolean;
  variant?: "poster" | "backdrop";
}) {
  const model = useMemo(() => new Artwork(api), [api]);
  const { image, status } = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void model.load(artwork, variant);
        }
      },
      { rootMargin: "160px" },
    );
    if (element.current) observer.observe(element.current);
    return () => {
      observer.disconnect();
      model.clear();
    };
  }, [model, artwork, variant]);
  return (
    <div
      ref={element}
      className={`artwork${square ? " artwork-square" : ""}${variant === "backdrop" ? " artwork-backdrop" : ""}`}
      hidden={status === "unavailable"}
      aria-hidden="true"
    >
      {image &&
        image.fingerprint ===
          (variant === "backdrop" ? artwork.backdrop_fingerprint : artwork.fingerprint) && (
          <img
            src={image.data_url}
            alt=""
            width={image.width}
            height={image.height}
            decoding="async"
          />
        )}
    </div>
  );
}
