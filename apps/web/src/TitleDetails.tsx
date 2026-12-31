import { useState, type ReactNode } from "react";
import type { TitleDetails } from "@foxytail/contracts";
import {
  combinedRating,
  crewByRole,
  endsAtLabel,
  ratingGroupLabels,
  ratingSourceLabel,
  ratingText,
  relatedTitleText,
  releaseDateLabel,
  runtimeLabel,
  type RatingGroup,
  type RelatedTitleFilter,
  type TitleRating,
} from "@foxytail/features";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { YoutubePlayer } from "./youtube/YoutubePlayer";
import { useMinuteClock } from "./useMinuteClock";
import "./title-details.css";

const keyRoles = ["Creator", "Director", "Screenplay", "Writer", "Novel"];
type Ending = {
  duration?: number;
  resume?: { position: number; duration: number } | null;
};

function EndsAt({ duration, ending }: { duration: number; ending: Ending }) {
  const now = useMinuteClock();
  const label = endsAtLabel(duration, ending.resume, now);
  return label ? <span>{label}</span> : null;
}

function DetailValues({
  values,
  text = (value) => value,
  onOpen,
}: {
  values: string[];
  text?: (value: string) => string;
  onOpen?: ((value: string) => void) | undefined;
}) {
  if (!onOpen) return values.map(text).join(", ");
  return (
    <span className="title-detail-values">
      {values.map((value, index) => (
        <button
          type="button"
          className="title-detail-link"
          key={`${value}:${index}`}
          onClick={() => onOpen(value)}
        >
          <span>{text(value)}</span>
          <Icon name="chevronRight" />
        </button>
      ))}
    </span>
  );
}
function CombinedRating({ ratings, group }: { ratings: TitleRating[]; group: RatingGroup }) {
  const score = combinedRating(ratings, group);
  if (score === null) return null;
  return (
    <span
      className="media-rating media-rating-combined"
      aria-label={`${ratingGroupLabels[group]}: ${score.toFixed(1)} out of 10`}
    >
      <span className="media-rating-source">{ratingGroupLabels[group]}</span>
      <strong>
        {score.toFixed(1)}
        <span className="media-rating-scale">/10</span>
      </strong>
    </span>
  );
}

export function TitleFacts({
  details,
  year,
  genres,
  ending,
  children,
}: {
  details?: TitleDetails | null;
  year?: number | null;
  genres: string[];
  ending?: Ending;
  children?: ReactNode;
}) {
  return (
    <div className="media-facts">
      {year && <span>{year}</span>}
      {details?.certification && (
        <span className="media-certification">{details.certification}</span>
      )}
      {details?.runtime && <span>{runtimeLabel(details.runtime)}</span>}
      {ending && (
        <EndsAt duration={ending.duration || (details?.runtime ?? 0) * 60} ending={ending} />
      )}
      {details && details.ratings.length > 1 && (
        <>
          <CombinedRating ratings={details.ratings} group="median" />
          <CombinedRating ratings={details.ratings} group="critics" />
        </>
      )}
      {details?.ratings?.map((rating) => (
        <span
          key={rating.source}
          className="media-rating"
          aria-label={`${ratingSourceLabel(rating.source)}: ${rating.value} out of ${rating.scale}`}
        >
          <span className="media-rating-source">{ratingSourceLabel(rating.source)}</span>
          <strong>{ratingText(rating)}</strong>
        </span>
      ))}
      {genres.length > 0 && <span>{genres.join(" · ")}</span>}
      {children}
    </div>
  );
}

export function TitleTagline({ details }: { details?: TitleDetails | null }) {
  return details?.tagline ? <p className="media-tagline">{details.tagline}</p> : null;
}

export function KeyCrew({
  details,
  onPerson,
}: {
  details?: TitleDetails | null;
  onPerson: (name: string) => void;
}) {
  const roles = crewByRole(details?.crew ?? []).filter(([role]) => keyRoles.includes(role));
  if (!roles.length) return null;
  return (
    <dl className="media-key-crew">
      {roles.map(([role, names]) => (
        <div key={role}>
          <dt>{role}</dt>
          <dd>
            <DetailValues values={names} onOpen={onPerson} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function TrailerLink({
  details,
  labelled = false,
}: {
  details?: TitleDetails | null;
  labelled?: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  if (!details?.trailer) return null;
  return (
    <>
      <button
        type="button"
        className={labelled ? "button-with-icon" : "icon-button"}
        aria-label="Play trailer"
        title={labelled ? undefined : "Play trailer"}
        onClick={() => setPlaying(true)}
      >
        <Icon name={labelled ? "play" : "movies"} />
        {labelled && "Trailer"}
      </button>
      {playing && (
        <Modal title="Trailer" className="trailer-modal" onClose={() => setPlaying(false)}>
          <YoutubePlayer video={details.trailer} title="Trailer" start={null} />
        </Modal>
      )}
    </>
  );
}

export function TitleAbout({
  details,
  onTag,
  selectedTags = [],
  onBrowse,
  onPerson,
}: {
  details?: TitleDetails | null | undefined;
  onTag: (tag: string) => void;
  selectedTags?: readonly string[];
  onBrowse?: (filter: RelatedTitleFilter) => void;
  onPerson: (name: string) => void;
}) {
  if (!details) return null;
  const crew = crewByRole(details.crew).filter(([role]) => !keyRoles.includes(role));
  const values = (field: RelatedTitleFilter["field"], entries: string[]) =>
    entries.length ? (
      <DetailValues
        values={entries}
        text={(value) => relatedTitleText({ field, value })}
        onOpen={onBrowse && ((value) => onBrowse({ field, value }))}
      />
    ) : null;
  const facts: [string, ReactNode][] = [
    ["Released", releaseDateLabel(details.releaseDate)],
    ["Original title", details.originalTitle ?? ""],
    [
      "Original language",
      values("original_language", details.originalLanguage ? [details.originalLanguage] : []),
    ],
    ["Seasons", details.seasons ? String(details.seasons) : ""],
    ["Episodes", details.episodes ? String(details.episodes) : ""],
    ["Status", details.status && details.status !== "Released" ? details.status : ""],
    ["Networks", values("networks", details.networks)],
    ["Studios", values("studios", details.studios)],
    ["Countries", values("countries", details.countries)],
    ["Collection", values("collection", details.collection ? [details.collection] : [])],
    ...crew.map(([role, names]): [string, ReactNode] => [
      role,
      <DetailValues key={role} values={names} onOpen={onPerson} />,
    ]),
  ];
  const shown = facts.filter(([, value]) => value);
  if (!shown.length && !details.keywords.length) return null;
  return (
    <section className="title-section" aria-labelledby="title-about">
      <h2 id="title-about">About</h2>
      {shown.length > 0 && (
        <dl className="title-facts">
          {shown.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {details.keywords.length > 0 && (
        <ul className="title-tags" aria-label="Tags">
          {details.keywords.map((keyword) => (
            <li key={keyword}>
              <button
                type="button"
                onClick={() => onTag(keyword)}
                disabled={
                  selectedTags.length >= 10 &&
                  !selectedTags.some((tag) => tag.toLowerCase() === keyword.toLowerCase())
                }
                title={selectedTags.length >= 10 ? "You can select up to 10 tags." : undefined}
              >
                {keyword}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
