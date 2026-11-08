import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { bookPageUrl } from "@foxytail/features";

export class PageImages {
  private urls = new Map<number, Promise<string>>();
  constructor(
    private api: Api,
    private book: string,
    private file: string,
  ) {}
  load(page: number) {
    let url = this.urls.get(page);
    if (!url) {
      url = this.api
        .binary(bookPageUrl(this.book, this.file, page))
        .then((blob) => URL.createObjectURL(blob));
      url.catch(() => this.urls.delete(page));
      this.urls.set(page, url);
    }
    return url;
  }
  dispose() {
    for (const url of this.urls.values())
      void url.then((value) => URL.revokeObjectURL(value)).catch(() => undefined);
    this.urls.clear();
  }
}

export function usePageImage(images: PageImages, page: number, enabled = true) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setFailed(false);
    images.load(page).then(
      (value) => active && setUrl(value),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [images, page, enabled]);
  return { url, failed };
}
