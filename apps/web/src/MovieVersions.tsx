import type { MovieVersion } from "@foxytail/contracts";
import {
  chapterTime,
  extraTypes,
  fileSizeLabel,
  mediaFormats,
  resolutionLabel,
  runtimeLabel,
  trackLanguages,
} from "@foxytail/features";
import { Icon } from "./Icon";
import "./movie-versions.css";

function languages(names: string[], limit = 4) {
  return names.length > limit
    ? `${names.slice(0, limit).join(", ")} +${names.length - limit}`
    : names.join(", ");
}

function VersionCard({
  version,
  disabled,
  resume,
  play,
  onDelete,
}: {
  version: MovieVersion;
  disabled: boolean;
  resume: boolean;
  play: (version: MovieVersion, resume?: boolean, position?: number) => void;
  onDelete?: (version: MovieVersion) => void;
}) {
  const audio = trackLanguages(version.tracks, "audio");
  const subtitles = trackLanguages(version.tracks, "subtitle");
  const facts = [
    fileSizeLabel(version.size),
    runtimeLabel(Math.round(version.duration / 60)),
    version.bitrate ? `${(version.bitrate / 1_000_000).toFixed(1)} Mbps` : "",
  ].filter(Boolean);
  const unavailable = disabled || !version.available;
  return (
    <li className="movie-version" data-unavailable={!version.available || undefined}>
      <div className="movie-version-main">
        <div className="movie-version-badges">
          {version.resolution && (
            <span className="media-badge media-badge-strong">
              {resolutionLabel(version.resolution)}
            </span>
          )}
          {mediaFormats(version.tracks).map((format) => (
            <span key={format} className="media-badge">
              {format}
            </span>
          ))}
          {version.extraType && (
            <span className="media-badge">{extraTypes[version.extraType]}</span>
          )}
          {!version.available && <span className="media-badge">Unavailable</span>}
        </div>
        {facts.length > 0 && <p className="movie-version-facts">{facts.join(" · ")}</p>}
        {(audio.length > 0 || subtitles.length > 0) && (
          <dl className="movie-version-languages">
            {audio.length > 0 && (
              <div>
                <dt>Audio</dt>
                <dd>{languages(audio)}</dd>
              </div>
            )}
            {subtitles.length > 0 && (
              <div>
                <dt>Subtitles</dt>
                <dd>{languages(subtitles)}</dd>
              </div>
            )}
          </dl>
        )}
        <p className="movie-version-file" title={version.filename}>
          {version.filename}
        </p>
      </div>
      <div className="movie-version-actions">
        <button
          className="button-with-icon"
          disabled={unavailable}
          aria-label={`Play ${version.filename}`}
          onClick={() => play(version)}
        >
          <Icon name="play" filled />
          Play
        </button>
        {resume && (
          <button
            className="movie-version-restart"
            disabled={unavailable}
            onClick={() => play(version, false)}
          >
            From start
          </button>
        )}
        {onDelete && (
          <button
            className="button-with-icon danger"
            disabled={disabled}
            aria-label={`Delete ${version.filename}`}
            onClick={() => onDelete(version)}
          >
            <Icon name="trash" />
            Delete
          </button>
        )}
      </div>
      {version.chapters.length > 0 && (
        <details className="movie-version-chapters">
          <summary>
            <Icon name="chapters" />
            {version.chapters.length} chapters
          </summary>
          <ol>
            {version.chapters.map((chapter) => (
              <li key={chapter.index}>
                <button disabled={unavailable} onClick={() => play(version, false, chapter.start)}>
                  <time>{chapterTime(chapter.start)}</time>
                  {chapter.title && <span> {chapter.title}</span>}
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}
    </li>
  );
}

export function MovieVersions({
  rows,
  disabled,
  resume,
  play,
  onDelete,
}: {
  rows: MovieVersion[];
  disabled: boolean;
  resume: (edition: string | null | undefined) => boolean;
  play: (version: MovieVersion, resume?: boolean, position?: number) => void;
  onDelete?: (version: MovieVersion) => void;
}) {
  return (
    <ul className="movie-versions">
      {rows.map((version) => (
        <VersionCard
          key={version.fileId}
          version={version}
          disabled={disabled}
          resume={resume(version.editionId)}
          play={play}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}
