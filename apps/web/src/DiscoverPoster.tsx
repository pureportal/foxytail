import { useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { DiscoverImage } from "@foxytail/contracts";

export function DiscoverImageView({
  api,
  file,
  size,
  className,
}: {
  api: Api;
  file: string | null | undefined;
  size: "w185" | "w342" | "w500" | "w1280";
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
        void api
          .request<DiscoverImage>(`/api/v1/discover/images/${size}/${encodeURIComponent(file)}`)
          .then((image) => {
            if (active) setSource(image.data_url);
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
