import type { CSSProperties } from "react";
import "./book-cover.css";

function hue(text: string) {
  let hash = 0;
  for (const character of text) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  return hash % 360;
}

export function BookCover({ title, authors }: { title: string; authors: readonly string[] }) {
  const tone = hue(`${title}${authors[0] ?? ""}`);
  return (
    <span className="book-cover" style={{ "--book-hue": tone } as CSSProperties}>
      <span className="book-cover-title">{title}</span>
      {authors[0] && <span className="book-cover-author">{authors[0]}</span>}
    </span>
  );
}
