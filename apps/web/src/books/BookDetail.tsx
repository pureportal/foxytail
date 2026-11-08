import { useState, type RefObject } from "react";
import type { Api } from "@foxytail/sdk";
import type { BookDetail as Detail, BookFile } from "@foxytail/contracts";
import {
  bookCategoryLabels,
  bookFileUrl,
  bookFormatLabel,
  formatBytes,
  languageName,
  preferredFile,
  readableFiles,
  readingPercent,
  volumeLabel,
  type BookFilters,
} from "@foxytail/features";
import { MediaHero } from "../MediaHero";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import { notify } from "../Toasts";
import { BookCover } from "./BookCover";
import { BookCard } from "./BookCard";

function extension(format: string) {
  return format === "fbz" ? "fb2.zip" : format;
}

export function BookDetail({
  api,
  detail,
  busy,
  heading,
  onBack,
  onRead,
  onOpen,
  onBrowse,
  onFinished,
}: {
  api: Api;
  detail: Detail;
  busy: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  onRead: (file: string) => void;
  onOpen: (book: string) => void;
  onBrowse: (filters: Partial<BookFilters>) => void;
  onFinished: (finished: boolean) => void;
}) {
  const { book } = detail;
  const readable = readableFiles(detail);
  const [chosen, setChosen] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const file = readable.find((entry) => entry.id === chosen) ?? preferredFile(detail);
  const percent = readingPercent(book.progress);
  const available = detail.files.filter((entry) => entry.available);
  const download = async (entry: BookFile) => {
    setDownloading(entry.id);
    try {
      const blob = await api.binary(bookFileUrl(book.id, entry.id, true));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${book.title.replace(/[\\/:*?"<>|]/g, "_")}.${extension(entry.format)}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      notify(`Could not download ${book.title}`);
    } finally {
      setDownloading(null);
    }
  };
  const facts = [
    book.year ? String(book.year) : null,
    detail.pages ? `${detail.pages} pages` : null,
    book.language ? languageName(book.language) || book.language : null,
  ].filter(Boolean);
  return (
    <>
      <div className="detail-navigation">
        <button className="media-back button-with-icon" onClick={onBack}>
          <Icon name="back" />
          Back to books
        </button>
      </div>
      <MediaHero
        api={api}
        artwork={book.artwork}
        fallback={<BookCover title={book.title} authors={book.authors} />}
      >
        <p className="book-kicker">
          <span>{bookCategoryLabels[book.category]}</span>
          {book.series && (
            <button
              type="button"
              className="link-button"
              onClick={() => onBrowse({ series: book.series!, sort: "series" })}
            >
              {[book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")}
            </button>
          )}
        </p>
        <h1 ref={heading} tabIndex={-1}>
          {book.title}
        </h1>
        {book.authors.length > 0 && (
          <p className="book-authors">
            {book.authors.map((author, index) => (
              <span key={author}>
                {index > 0 && ", "}
                <button type="button" className="link-button" onClick={() => onBrowse({ author })}>
                  {author}
                </button>
              </span>
            ))}
          </p>
        )}
        {facts.length > 0 && (
          <div className="media-facts">
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </div>
        )}
        {detail.overview && <p className="media-overview">{detail.overview}</p>}
        {book.genres.length > 0 && (
          <ul className="book-genres" aria-label="Genres">
            {book.genres.slice(0, 8).map((genre) => (
              <li key={genre}>
                <button type="button" onClick={() => onBrowse({ genres: [genre] })}>
                  {genre}
                </button>
              </li>
            ))}
          </ul>
        )}
        {!book.available && <p className="media-availability">Not on disk</p>}
        {percent !== null && percent > 0 && percent < 100 && (
          <div className="book-reading-progress">
            <span className="book-progress-track" aria-hidden="true">
              <span style={{ inlineSize: `${percent}%` }} />
            </span>
            <span>{percent}% read</span>
          </div>
        )}
        <div className="media-playback">
          {file && (
            <button
              className="primary button-with-icon"
              disabled={busy}
              onClick={() => onRead(file.id)}
            >
              <Icon name="book" />
              {percent === null || percent === 0
                ? "Read"
                : percent === 100
                  ? "Read again"
                  : "Continue reading"}
            </button>
          )}
          {readable.length > 1 && file && (
            <label className="book-format-choice">
              <span className="sr-only">Format</span>
              <select value={file.id} onChange={(event) => setChosen(event.target.value)}>
                {readable.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {bookFormatLabel(entry.format)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {available.length > 0 && (
            <button
              className="button-with-icon"
              disabled={downloading !== null}
              onClick={() => void download(file ?? available[0]!)}
            >
              {downloading === (file ?? available[0]!).id ? <Spinner /> : <Icon name="download" />}
              Download
            </button>
          )}
          <button
            className="button-with-icon"
            disabled={busy}
            onClick={() => onFinished(percent !== 100)}
          >
            <Icon name={percent === 100 ? "replay" : "check"} />
            {percent === 100 ? "Mark as unread" : "Mark as finished"}
          </button>
        </div>
      </MediaHero>
      {detail.volumes.length > 1 && (
        <section className="title-section" aria-labelledby="book-volumes">
          <h2 id="book-volumes">{book.series}</h2>
          <ul className="media-grid book-volumes" aria-label={`${book.series} volumes`}>
            {detail.volumes.map((volume) => (
              <BookCard
                key={volume.id}
                api={api}
                book={volume}
                disabled={busy || volume.id === book.id}
                onOpen={() => onOpen(volume.id)}
              />
            ))}
          </ul>
        </section>
      )}
      <section className="title-section" aria-labelledby="book-files">
        <h2 id="book-files">{detail.files.length > 1 ? "Formats" : "File"}</h2>
        <ul className="book-files">
          {detail.files.map((entry) => (
            <li key={entry.id} data-unavailable={!entry.available || undefined}>
              <span className="book-file-format">{bookFormatLabel(entry.format)}</span>
              <span className="book-file-meta">
                {[
                  formatBytes(entry.size),
                  entry.pages ? `${entry.pages} pages` : null,
                  entry.reader === "download" ? "Download only" : null,
                  entry.available ? null : "Not on disk",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {entry.available && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Download ${bookFormatLabel(entry.format)}`}
                  disabled={downloading !== null}
                  onClick={() => void download(entry)}
                >
                  {downloading === entry.id ? <Spinner /> : <Icon name="download" />}
                </button>
              )}
            </li>
          ))}
        </ul>
        {(detail.publisher || detail.isbn) && (
          <dl className="book-facts">
            {detail.publisher && (
              <div>
                <dt>Publisher</dt>
                <dd>{detail.publisher}</dd>
              </div>
            )}
            {detail.isbn && (
              <div>
                <dt>ISBN</dt>
                <dd>{detail.isbn}</dd>
              </div>
            )}
          </dl>
        )}
      </section>
    </>
  );
}
