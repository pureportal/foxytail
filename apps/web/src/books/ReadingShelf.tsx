import type { Api } from "@foxytail/sdk";
import type { Book } from "@foxytail/contracts";
import { readingPercent, volumeLabel } from "@foxytail/features";
import { ArtworkImage } from "../ArtworkImage";
import { useContextMenu, type MenuAction } from "../ContextMenu";
import { BookCover } from "./BookCover";

function ReadingCard({
  api,
  book,
  percent,
  onOpen,
  actions,
}: {
  api: Api;
  book: Book;
  percent: number;
  onOpen: () => void;
  actions: () => MenuAction[];
}) {
  const context = useContextMenu(`${book.title} actions`, actions);
  return (
    <li>
      <button
        type="button"
        className="reading-card"
        aria-label={`${book.title}, ${percent}% read`}
        onClick={onOpen}
        {...context.triggerProps}
      >
        <span className="reading-card-cover">
          <span className="reading-card-fallback" aria-hidden="true">
            <BookCover title={book.title} authors={book.authors} />
          </span>
          {book.artwork && <ArtworkImage api={api} artwork={book.artwork} />}
        </span>
        <span className="reading-card-copy">
          <strong>{book.title}</strong>
          <span>
            {book.series
              ? [book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")
              : book.authors[0]}
          </span>
          <span className="reading-card-progress" aria-hidden="true">
            <span style={{ inlineSize: `${Math.max(3, percent)}%` }} />
          </span>
          <small>{percent}%</small>
        </span>
      </button>
      {context.menu}
    </li>
  );
}

export function ReadingShelf({
  api,
  books,
  onOpen,
  actions,
}: {
  api: Api;
  books: Book[];
  onOpen: (book: string) => void;
  actions: (book: Book) => MenuAction[];
}) {
  return (
    <section className="reading-shelf" aria-labelledby="reading-shelf-heading">
      <h2 id="reading-shelf-heading">Continue reading</h2>
      <ul>
        {books.map((book) => {
          const percent = readingPercent(book.progress) ?? 0;
          return (
            <ReadingCard
              key={book.id}
              api={api}
              book={book}
              percent={percent}
              onOpen={() => onOpen(book.id)}
              actions={() => actions(book)}
            />
          );
        })}
      </ul>
    </section>
  );
}
