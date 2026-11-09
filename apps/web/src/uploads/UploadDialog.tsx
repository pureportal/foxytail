import type { DiscoverItem, DiscoverPage, Identity, UploadTarget } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { useEffect, useRef, useState } from "react";
import { ActionDialog } from "../ActionDialog";
import { DiscoverImageView } from "../DiscoverPoster";
import { notify } from "../Toasts";
import { useUploads } from "./UploadsProvider";

type Kind = "movie" | "series" | "anime" | "adult" | "hentai";

const kinds: [Kind, string][] = [
  ["movie", "Movies"],
  ["series", "Series"],
  ["anime", "Anime"],
  ["adult", "Adult"],
  ["hentai", "Hentai"],
];

export function uploadTarget(kind: Kind, item: DiscoverItem): UploadTarget {
  const restricted = kind === "adult" || kind === "hentai";
  const movie = item.entity === "movie";
  return {
    type: "title",
    tmdb_id: item.id,
    protected: restricted,
    kind: movie ? "movie" : kind === "series" || kind === "adult" ? "series" : "anime",
  };
}

function TitlePicker({
  api,
  identity,
  choose,
}: {
  api: Api;
  identity: Identity;
  choose: (kind: Kind, item: DiscoverItem) => void;
}) {
  const [kind, setKind] = useState<Kind>("movie");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<DiscoverItem[]>([]);
  const [busy, setBusy] = useState(false);
  const available = kinds.filter(
    ([value]) => (value !== "adult" && value !== "hentai") || (identity.adult && identity.unlocked),
  );
  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setItems([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setBusy(true);
      api
        .request<DiscoverPage>(
          `/api/v1/discover?${new URLSearchParams({ kind, page: "1", query: text })}`,
        )
        .then((page) => active && setItems(page.items.slice(0, 12)))
        .catch((error) => active && notify(message(error)))
        .finally(() => active && setBusy(false));
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, kind, query]);
  return (
    <div className="upload-picker">
      <div className="segmented" role="tablist" aria-label="Type">
        {available.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={kind === value}
            onClick={() => setKind(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="full-width">
        Title
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <ul className="upload-results" aria-busy={busy}>
        {items.map((item) => (
          <li key={`${item.entity}:${item.id}`}>
            <button type="button" onClick={() => choose(kind, item)}>
              <DiscoverImageView
                api={api}
                file={item.poster}
                size="w185"
                className="upload-result-poster"
              />
              <span>
                <strong>{item.title}</strong>
                {item.year && <span>{item.year}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FileDrop({ onFiles }: { onFiles: (files: File[]) => void }) {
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
        event.stopPropagation();
        setOver(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length) onFiles(files);
      }}
    >
      <p>Drop video files here</p>
      <button type="button" className="primary" onClick={() => input.current?.click()}>
        Choose files
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept="video/*,.mkv,.avi,.m2ts,.ts"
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
  const queue = useUploads();
  const [chosen, setChosen] = useState<{ kind: Kind; item: DiscoverItem } | null>(null);
  if (!chosen)
    return (
      <TitlePicker
        api={api}
        identity={identity}
        choose={(kind, item) => setChosen({ kind, item })}
      />
    );
  const title = chosen.item.year ? `${chosen.item.title} (${chosen.item.year})` : chosen.item.title;
  return (
    <div className="upload-flow">
      <div className="upload-chosen">
        <strong>{title}</strong>
        <button type="button" className="link-button" onClick={() => setChosen(null)}>
          Change
        </button>
      </div>
      <FileDrop
        onFiles={(files) => {
          if (!queue) return;
          void queue
            .add(files, uploadTarget(chosen.kind, chosen.item), title)
            .then(close)
            .catch((error) => notify(message(error)));
        }}
      />
    </div>
  );
}

export function UploadButton({ api, identity }: { api: Api; identity: Identity }) {
  return (
    <ActionDialog label="Upload" icon="upload" title="Upload">
      {(close) => <UploadFlow api={api} identity={identity} close={close} />}
    </ActionDialog>
  );
}
