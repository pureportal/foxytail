import type { DiscoverItem, DiscoverPage, Identity, UploadTarget } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { useEffect, useRef, useState } from "react";
import { ActionDialog } from "../ActionDialog";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon, type IconName } from "../Icon";
import { notify } from "../Toasts";
import { useUploads } from "./UploadsProvider";

type VideoKind = "movie" | "series" | "anime" | "adult" | "hentai";
type BookKind = "book" | "children" | "comic" | "manga";
type Kind = VideoKind | BookKind;

type KindOption = { kind: Kind; label: string; icon: IconName; restricted?: boolean };

const kindOptions: KindOption[] = [
  { kind: "movie", label: "Movie", icon: "movies" },
  { kind: "series", label: "Series", icon: "series" },
  { kind: "anime", label: "Anime", icon: "series" },
  { kind: "book", label: "Book", icon: "book" },
  { kind: "children", label: "Children's book", icon: "book" },
  { kind: "comic", label: "Comic", icon: "book" },
  { kind: "manga", label: "Manga", icon: "book" },
  { kind: "adult", label: "Adult", icon: "movies", restricted: true },
  { kind: "hentai", label: "Hentai", icon: "series", restricted: true },
];

const VIDEO_FILES = "video/*,.mkv,.avi,.m2ts,.ts";
const BOOK_FILES =
  ".epub,.kepub,.mobi,.prc,.azw,.azw3,.azw4,.kfx,.fb2,.fbz,.pdf,.cbz,.cbr,.cb7,.cbt,.djvu,.djv,.txt,.rtf,.docx,.odt,.lit,.pdb";

function isBook(kind: Kind): kind is BookKind {
  return kind === "book" || kind === "children" || kind === "comic" || kind === "manga";
}

export function uploadTarget(kind: VideoKind, item: DiscoverItem): UploadTarget {
  const restricted = kind === "adult" || kind === "hentai";
  const movie = item.entity === "movie";
  return {
    type: "title",
    tmdb_id: item.id,
    protected: restricted,
    kind: movie ? "movie" : kind === "series" || kind === "adult" ? "series" : "anime",
  };
}

function KindPicker({ identity, choose }: { identity: Identity; choose: (kind: Kind) => void }) {
  return (
    <ul className="upload-kinds" aria-label="What are you uploading?">
      {kindOptions
        .filter((option) => !option.restricted || (identity.adult && identity.unlocked))
        .map((option) => (
          <li key={option.kind}>
            <button type="button" onClick={() => choose(option.kind)}>
              <span className="upload-kind-icon">
                <Icon name={option.icon} />
              </span>
              {option.label}
            </button>
          </li>
        ))}
    </ul>
  );
}

function TitlePicker({
  api,
  kind,
  choose,
}: {
  api: Api;
  kind: VideoKind;
  choose: (item: DiscoverItem) => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; items: DiscoverItem[] } | null>(null);
  const text = query.trim();
  useEffect(() => {
    if (!text) return;
    let active = true;
    const timer = setTimeout(() => {
      api
        .request<DiscoverPage>(
          `/api/v1/discover?${new URLSearchParams({ kind, page: "1", query: text })}`,
        )
        .then((page) => active && setFound({ query: text, items: page.items.slice(0, 12) }))
        .catch((error) => active && notify(message(error)));
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, kind, text]);
  const items = text && found?.query === text ? found.items : null;
  return (
    <div className="upload-step">
      <input
        type="search"
        aria-label="Title"
        placeholder="Search for the title"
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {text && !items && <p className="upload-status">Searching…</p>}
      {items?.length === 0 && <p className="upload-status">No matches</p>}
      {items && items.length > 0 && (
        <ul className="upload-results" aria-label="Matches">
          {items.map((item) => (
            <li key={`${item.entity}:${item.id}`}>
              <button type="button" onClick={() => choose(item)}>
                <DiscoverImageView
                  api={api}
                  file={item.poster}
                  size="w185"
                  className="upload-result-poster"
                />
                <strong>{item.title}</strong>
                {item.year && <span>{item.year}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FileDrop({ accept, onFiles }: { accept: string; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className="upload-drop"
      data-over={over || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length) onFiles(files);
      }}
    >
      <Icon name="upload" />
      <p>Drop files here</p>
      <button type="button" className="primary" onClick={() => input.current?.click()}>
        Choose files
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={accept}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}

function UploadFlow({ api, identity, close }: { api: Api; identity: Identity; close: () => void }) {
  const uploads = useUploads();
  const [kind, setKind] = useState<Kind | null>(null);
  const [item, setItem] = useState<DiscoverItem | null>(null);
  const option = kindOptions.find((entry) => entry.kind === kind);
  const send = (files: File[], target: UploadTarget, title: string) => {
    if (!uploads) return;
    void uploads.upload(files, target, title).then((added) => {
      if (added) close();
    });
  };
  if (!kind || !option) return <KindPicker identity={identity} choose={setKind} />;
  const back = () => (item ? setItem(null) : setKind(null));
  const title = item ? (item.year ? `${item.title} (${item.year})` : item.title) : option.label;
  return (
    <div className="upload-flow">
      <div className="upload-crumbs">
        <button type="button" className="button-with-icon" onClick={back}>
          <Icon name="back" />
          Back
        </button>
        <span className="upload-chosen">
          {item ? (
            <DiscoverImageView
              api={api}
              file={item.poster}
              size="w185"
              className="upload-chosen-poster"
            />
          ) : (
            <span className="upload-kind-icon">
              <Icon name={option.icon} />
            </span>
          )}
          <strong>{title}</strong>
        </span>
      </div>
      {isBook(kind) ? (
        <FileDrop
          accept={BOOK_FILES}
          onFiles={(files) => send(files, { type: "book", category: kind }, option.label)}
        />
      ) : item ? (
        <FileDrop
          accept={VIDEO_FILES}
          onFiles={(files) => send(files, uploadTarget(kind, item), title)}
        />
      ) : (
        <TitlePicker api={api} kind={kind} choose={setItem} />
      )}
    </div>
  );
}

export function UploadButton({ api, identity }: { api: Api; identity: Identity }) {
  return (
    <ActionDialog label="Upload" icon="upload" title="Upload" compact>
      {(close) => <UploadFlow api={api} identity={identity} close={close} />}
    </ActionDialog>
  );
}
