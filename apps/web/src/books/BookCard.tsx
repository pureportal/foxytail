import type { Api } from "@foxytail/sdk";
import type { Book } from "@foxytail/contracts";
import { bookByline, bookCategoryLabels, readingPercent } from "@foxytail/features";
import { MediaPoster } from "../MediaPoster";
import type { MenuAction } from "../ContextMenu";
import { BookCover } from "./BookCover";

function bookCardMeta(book: Book) {
  const percent = readingPercent(book.progress);
  return (
    <>
      <span>{bookByline(book) || bookCategoryLabels[book.category]}</span>
      {percent !== null && percent < 100 && <span className="sr-only">{percent}% read</span>}
      {!book.available && <span>Not on disk</span>}
    </>
  );
}

export function BookCard({
  api,
  book,
  disabled,
  onOpen,
  actions,
}: {
  api: Api;
  book: Book;
  disabled: boolean;
  onOpen: () => void;
  actions?: () => MenuAction[];
}) {
  const percent = readingPercent(book.progress);
  return (
    <MediaPoster
      api={api}
      id={book.id}
      title={book.title}
      label={[book.title, book.authors[0]].filter(Boolean).join(" by ")}
      artwork={book.artwork}
      icon="book"
      fallback={<BookCover title={book.title} authors={book.authors} />}
      watched={percent === 100}
      progress={percent === null ? undefined : percent / 100}
      unavailable={!book.available}
      disabled={disabled}
      onOpen={onOpen}
      actions={actions}
    >
      {bookCardMeta(book)}
    </MediaPoster>
  );
}
