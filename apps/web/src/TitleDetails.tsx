import type { ReactNode } from "react";
import type { Api } from "@foxytail/sdk";
import type { Person, TitleDetails } from "@foxytail/contracts";
import { crewByRole, languageName, releaseDateLabel, runtimeLabel } from "@foxytail/features";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";
import "./title-details.css";

const keyRoles = ["Creator", "Director", "Screenplay", "Writer", "Novel"];
const ratingSources: Record<string, string> = {
  tmdb: "TMDB",
  imdb: "IMDb",
  rotten_tomatoes: "Rotten Tomatoes",
  metacritic: "Metacritic",
};

export function TitleFacts({
  details,
  year,
  genres,
  children,
}: {
  details?: TitleDetails | null;
  year?: number | null;
  genres: string[];
  children?: ReactNode;
}) {
  return (
    <div className="media-facts">
      {year && <span>{year}</span>}
      {details?.certification && (
        <span className="media-certification">{details.certification}</span>
      )}
      {details?.runtime && <span>{runtimeLabel(details.runtime)}</span>}
      {details?.ratings?.map((rating) => (
        <span
          key={rating.source}
          className="media-rating"
          aria-label={`${ratingSources[rating.source] ?? rating.source}: ${rating.value} out of ${rating.scale}`}
        >
          <span className="media-rating-source">
            {ratingSources[rating.source] ?? rating.source}
          </span>
          <strong>
            {rating.scale === 10 ? rating.value.toFixed(1) : rating.value}
            <span className="media-rating-scale">
              {rating.source === "rotten_tomatoes" ? "%" : `/${rating.scale}`}
            </span>
          </strong>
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

export function KeyCrew({ details }: { details?: TitleDetails | null }) {
  const roles = crewByRole(details?.crew ?? []).filter(([role]) => keyRoles.includes(role));
  if (!roles.length) return null;
  return (
    <dl className="media-key-crew">
      {roles.map(([role, names]) => (
        <div key={role}>
          <dt>{role}</dt>
          <dd>{names.slice(0, 3).join(", ")}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TrailerLink({ details }: { details?: TitleDetails | null }) {
  if (!details?.trailer) return null;
  return (
    <a
      className="button button-with-icon media-trailer"
      href={`https://www.youtube.com/watch?v=${encodeURIComponent(details.trailer)}`}
      target="_blank"
      rel="noreferrer"
    >
      <Icon name="play" />
      Trailer
    </a>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

function PersonCard({ api, person }: { api: Api; person: Person }) {
  return (
    <li className="title-person">
      <span className="title-person-photo">
        <span aria-hidden="true">{initials(person.name)}</span>
        {person.profile && (
          <DiscoverImageView
            api={api}
            file={person.profile}
            size="w185"
            className="title-person-image"
          />
        )}
      </span>
      <span className="title-person-name">{person.name}</span>
      {person.role && <span className="title-person-role">{person.role}</span>}
    </li>
  );
}

export function TitleCast({ api, details }: { api: Api; details?: TitleDetails | null }) {
  if (!details?.cast.length) return null;
  return (
    <section className="title-section" aria-labelledby="title-cast">
      <h2 id="title-cast">Cast</h2>
      <ul className="title-cast">
        {details.cast.map((person, index) => (
          <PersonCard key={`${person.name}:${index}`} api={api} person={person} />
        ))}
      </ul>
    </section>
  );
}

export function TitleAbout({
  details,
  onTag,
  selectedTags,
}: {
  details?: TitleDetails | null;
  onTag: (tag: string) => void;
  selectedTags: readonly string[];
}) {
  if (!details) return null;
  const crew = crewByRole(details.crew).filter(([role]) => !keyRoles.includes(role));
  const facts: [string, string][] = [
    ["Released", releaseDateLabel(details.release_date)],
    ["Original title", details.original_title ?? ""],
    ["Original language", languageName(details.original_language)],
    ["Seasons", details.seasons ? String(details.seasons) : ""],
    ["Episodes", details.episodes ? String(details.episodes) : ""],
    ["Status", details.status && details.status !== "Released" ? details.status : ""],
    ["Networks", details.networks.join(", ")],
    ["Studios", details.studios.join(", ")],
    ["Countries", details.countries.join(", ")],
    ["Collection", details.collection ?? ""],
    ...crew.map(([role, names]): [string, string] => [role, names.slice(0, 4).join(", ")]),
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
