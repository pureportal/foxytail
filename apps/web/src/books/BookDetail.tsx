import { useMemo, useState, type RefObject } from "react";
import type { Api } from "@foxytail/sdk";
import type { Book, BookDetail as Detail, BookFile } from "@foxytail/contracts";
import {
  bookCategoryLabels,
  bookFileUrl,
  bookFormatLabel,
  formatBytes,
  languageName,
  languageTag,
  plainOverview,
  preferredFile,
  preferredLanguage,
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
import { TitleStateButtons } from "../TitleStateButtons";
import type { ReturnTo } from "../routes";
import type { MenuAction } from "../ContextMenu";

function extension(format: string) {
  return format === "fbz" ? "fb2.zip" : format;
}

export function BookDetail({
  api,
  detail,
  related,
  busy,
  heading,
  back,
  onRead,
  onOpen,
  actions,
  onBrowse,
  onFinished,
  onFavorite,
}: {
  api: Api;
  detail: Detail;
  related: readonly Book[];
  busy: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  back: ReturnTo;
  onRead: (file: string) => void;
  onOpen: (book: string) => void;
  actions: (book: Book) => MenuAction[];
  onBrowse: (filters: Partial<BookFilters>) => void;
  onFinished: (finished: boolean) => void;
  onFavorite: (favorite: boolean) => void;
}) {
  const { book } = detail;
  const wanted = useMemo(() => navigator.languages.map(languageTag), []);
  const [chosenLanguage, setChosenLanguage] = useState<string | null>(null);
  const language =
    chosenLanguage && book.languages.includes(chosenLanguage)
      ? chosenLanguage
      : preferredLanguage(detail, wanted);
  const readable = readableFiles(detail, language);
  const [chosen, setChosen] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const file = readable.find((entry) => entry.id === chosen) ?? preferredFile(detail, language);
  const multilingual = book.languages.length > 1;
  const percent = readingPercent(book.progress);
  const available = detail.files.filter((entry) => entry.available);
  const download = async (entry: BookFile) => {
    setDownloading(entry.id);
    try {
      const blob = await api.binary(bookFileUrl(book.id, entry.id, true));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const edition = multilingual && entry.language ? ` [${entry.language}]` : "";
      link.download = `${book.title.replace(/[\\/:*?"<>|]/g, "_")}${edition}.${extension(entry.format)}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      notify(`Could not download ${book.title}`);
    } finally {
      setDownloading(null);
    }
  };
  const facts: { label: string; browse?: Partial<BookFilters> }[] = [
    ...(book.year ? [{ label: String(book.year), browse: { year: book.year } }] : []),
    ...(detail.pages ? [{ label: `${detail.pages} pages` }] : []),
    ...book.languages.map((language) => ({
      label: languageName(language) || language,
      browse: { language },
    })),
  ];
  const author = book.authors[0];
  return (
    <>
      <div className="detail-navigation">
        <button className="media-back button-with-icon" onClick={back.action}>
          <Icon name="back" />
          {back.label}
        </button>
      </div>
      <MediaHero
        api={api}
        artwork={book.artwork}
        fallback={<BookCover title={book.title} authors={book.authors} />}
      >
        <p className="book-kicker">
          <button
            type="button"
            className="link-button book-category"
            onClick={() => onBrowse({ category: book.category })}
          >
            {bookCategoryLabels[book.category]}
          </button>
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
            {facts.map((fact) =>
              fact.browse ? (
                <button
                  key={fact.label}
                  type="button"
                  className="link-button"
                  onClick={() => onBrowse(fact.browse!)}
                >
                  {fact.label}
                </button>
              ) : (
                <span key={fact.label}>{fact.label}</span>
              ),
            )}
          </div>
        )}
        {detail.overview && <p className="media-overview">{plainOverview(detail.overview)}</p>}
        {book.genres.length > 0 && (
          <ul className="tag-list" aria-label="Genres">
            {book.genres.slice(0, 12).map((genre) => (
              <li key={genre}>
                <button type="button" onClick={() => onBrowse({ genres: [genre] })}>
                  {genre}
                </button>
              </li>
            ))}
          </ul>
        )}
        {!book.available && <p className="media-availability">Not on disk</p>}
        <div className="media-playback">
          {file && (
            <button
              className="primary button-with-icon media-primary-action"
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
          {multilingual && language && (
            <label className="book-format-choice">
              <span className="sr-only">Language</span>
              <select
                value={language}
                onChange={(event) => {
                  setChosenLanguage(event.target.value);
                  setChosen(null);
                }}
              >
                {book.languages.map((entry) => (
                  <option key={entry} value={entry}>
                    {languageName(entry) || entry}
                  </option>
                ))}
              </select>
            </label>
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
              className="icon-button"
              aria-label="Download file"
              title="Download file"
              disabled={downloading !== null}
              onClick={() => void download(file ?? available[0]!)}
            >
              {downloading === (file ?? available[0]!).id ? <Spinner /> : <Icon name="download" />}
            </button>
          )}
          <TitleStateButtons
            type="book"
            favorite={book.favorite}
            watched={percent === 100}
            started={percent !== null && percent > 0}
            disabled={busy}
            onFavorite={onFavorite}
            onWatched={onFinished}
          />
        </div>
        <div className="media-notes">
          {percent !== null && percent > 0 && percent < 100 && (
            <div className="book-reading-progress">
              <span className="book-progress-track" aria-hidden="true">
                <span style={{ inlineSize: `${percent}%` }} />
              </span>
              <span>{percent}% read</span>
            </div>
          )}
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
                actions={volume.id === book.id ? undefined : () => actions(volume)}
              />
            ))}
          </ul>
        </section>
      )}
      {author && related.length > 0 && (
        <section className="title-section" aria-labelledby="book-related">
          <div className="section-heading">
            <h2 id="book-related">More by {author}</h2>
            <button type="button" className="link-button" onClick={() => onBrowse({ author })}>
              See all
            </button>
          </div>
          <ul className="media-grid book-volumes" aria-label={`More by ${author}`}>
            {related.map((other) => (
              <BookCard
                key={other.id}
                api={api}
                book={other}
                disabled={busy}
                onOpen={() => onOpen(other.id)}
                actions={() => actions(other)}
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
                  multilingual && entry.language ? languageName(entry.language) : null,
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
                <dd>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => onBrowse({ publisher: detail.publisher! })}
                  >
                    {detail.publisher}
                  </button>
                </dd>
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
