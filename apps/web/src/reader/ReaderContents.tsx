import { useEffect, useMemo, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Book, BookFile } from "@foxytail/contracts";
import { Icon } from "../Icon";
import type { ContentsEntry, ReaderLocation } from "./engine";
import { PageImages, usePageImage } from "./pageImages";

function Thumbnail({
  images,
  page,
  current,
  onOpen,
}: {
  images: PageImages;
  page: number;
  current: boolean;
  onOpen: () => void;
}) {
  const element = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const { url } = usePageImage(images, page, near);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry!.isIntersecting && setNear(true), {
      rootMargin: "300px",
    });
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (current) element.current?.scrollIntoView({ block: "center" });
  }, [current]);
  return (
    <button
      ref={element}
      type="button"
      className="reader-thumbnail"
      aria-current={current ? "page" : undefined}
      aria-label={`Page ${page + 1}`}
      onClick={onOpen}
    >
      {url ? <img src={url} alt="" draggable={false} /> : <span aria-hidden="true" />}
      <small>{page + 1}</small>
    </button>
  );
}

export function ReaderContents({
  api,
  book,
  file,
  entries,
  current,
  onOpen,
  onClose,
}: {
  api: Api;
  book: Book;
  file: BookFile;
  entries: ContentsEntry[];
  current: ReaderLocation | null;
  onOpen: (target: string) => void;
  onClose: () => void;
}) {
  const images = useMemo(() => new PageImages(api, book.id, file.id), [api, book.id, file.id]);
  useEffect(() => () => images.dispose(), [images]);
  const list = useRef<HTMLDivElement>(null);
  const pages = file.reader === "pages";
  const active = pages
    ? current?.locator
    : entries.findLast((entry) => entry.label === current?.chapter)?.target;
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-current="page"], button')?.focus();
  }, []);
  return (
    <aside className="reader-panel reader-contents" aria-label={pages ? "Pages" : "Contents"}>
      <header>
        <h2>{pages ? "Pages" : "Contents"}</h2>
        <button type="button" className="reader-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div ref={list} className={pages ? "reader-thumbnails" : "reader-toc"}>
        {pages
          ? entries.map((entry) => (
              <Thumbnail
                key={entry.target}
                images={images}
                page={Number(entry.target)}
                current={entry.target === active}
                onOpen={() => onOpen(entry.target)}
              />
            ))
          : entries.map((entry, index) => (
              <button
                key={`${entry.target}:${index}`}
                type="button"
                aria-current={entry.target === active ? "page" : undefined}
                style={{ paddingInlineStart: `${1 + entry.depth * 1.1}rem` }}
                onClick={() => onOpen(entry.target)}
              >
                {entry.label}
              </button>
            ))}
      </div>
    </aside>
  );
}
