import type { MovieVersion } from "@foxytail/contracts";
import { movieVersionLabel, chapterTime, extraTypes } from "@foxytail/features";

export function MovieVersions({
  rows,
  disabled,
  resume,
  play,
}: {
  rows: MovieVersion[];
  disabled: boolean;
  resume: (edition: string | null | undefined) => boolean;
  play: (version: MovieVersion, resume?: boolean, position?: number) => void;
}) {
  return (
    <ul className="rows movie-versions">
      {rows.map((version) => (
        <li key={version.file_id}>
          <span>{movieVersionLabel(version)}</span>
          {version.extra_type && <span>{extraTypes[version.extra_type]}</span>}
          {!version.available && <span>Unavailable</span>}
          <button disabled={disabled || !version.available} onClick={() => play(version)}>
            Play version
          </button>
          {resume(version.edition_id) && (
            <button disabled={disabled || !version.available} onClick={() => play(version, false)}>
              Play from start
            </button>
          )}
          {version.chapters.length > 0 && (
            <details>
              <summary>Chapters</summary>
              <ol>
                {version.chapters.map((chapter) => (
                  <li key={chapter.index}>
                    <button
                      disabled={disabled || !version.available}
                      onClick={() => play(version, false, chapter.start)}
                    >
                      {chapterTime(chapter.start)}
                      {chapter.title ? ` ${chapter.title}` : ""}
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
