import { useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { DiscoverImage } from "@foxytail/contracts";

type DiscoverImageSize = "w185" | "w342" | "w500" | "w1280";

export async function loadDiscoverImage(api: Api, size: DiscoverImageSize, file: string) {
  const image = await api.request<DiscoverImage>(
    `/api/v1/discover/images/${size}/${encodeURIComponent(file)}`,
  );
  return image.data_url;
}

export function DiscoverImageView({
  api,
  file,
  size,
  className,
}: {
  api: Api;
  file: string | null | undefined;
  size: DiscoverImageSize;
  className?: string;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    setSource(null);
    if (!file) return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void loadDiscoverImage(api, size, file)
          .then((image) => {
            if (active) setSource(image);
          })
          .catch(() => undefined);
      },
      { rootMargin: "240px" },
    );
    if (element.current) observer.observe(element.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [api, file, size]);
  return (
    <span ref={element} className={className} aria-hidden="true">
      {source && <img src={source} alt="" decoding="async" />}
    </span>
  );
}
