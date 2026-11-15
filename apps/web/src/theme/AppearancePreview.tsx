import type { Theme } from "@foxytail/design";
import { ratingBadge, type TitleRating } from "@foxytail/features";
import { Icon, type IconName } from "../Icon";

const destinations: readonly [IconName, string][] = [
  ["home", "Home"],
  ["movies", "Movies"],
  ["series", "Series"],
  ["music", "Music"],
];

const sample = (imdb: number, critics: number, letterboxd: number): TitleRating[] => [
  { source: "tmdb", value: imdb - 0.3, scale: 10 },
  { source: "imdb", value: imdb, scale: 10 },
  { source: "rotten_tomatoes", value: critics, scale: 100 },
  { source: "rotten_tomatoes_audience", value: critics - 6, scale: 100 },
  { source: "metacritic", value: critics - 9, scale: 100 },
  { source: "trakt", value: imdb * 10 - 2, scale: 100 },
  { source: "letterboxd", value: letterboxd, scale: 5 },
];

const posters: readonly [string, TitleRating[]][] = [
  ["Northern Lights", sample(8.1, 94, 4.1)],
  ["Nightfall", sample(6.9, 71, 3.4)],
  ["The Long Journey Home", sample(7.6, 88, 3.9)],
  ["Quiet Hours", sample(7.2, 63, 3.6)],
];

export function AppearancePreview({ theme }: { theme: Theme }) {
  return (
    <div
      className="appearance-preview"
      data-navigation={theme.layout.navigation}
      aria-hidden="true"
      inert
    >
      <nav className="preview-navigation">
        {destinations.map(([icon, name], index) => (
          <span key={name} className="preview-destination" data-active={index === 1 || undefined}>
            <Icon name={icon} />
            {name}
          </span>
        ))}
      </nav>
      <div className="preview-content">
        <section className="preview-hero" data-backdrop={theme.layout.backdrops || undefined}>
          <strong>The Long Journey Home</strong>
          <span>2025 · Adventure · 2 h 4 min</span>
          <span className="preview-actions">
            <span className="preview-button preview-primary">
              <Icon name="play" />
              Resume
            </span>
            <span className="preview-button">
              <Icon name="favorite" />
            </span>
          </span>
          <span className="preview-progress">
            <span />
          </span>
        </section>
        <span className="preview-heading">Continue watching</span>
        <span className="preview-posters">
          {posters.map(([title, ratings]) => (
            <span key={title} className="preview-poster">
              <span className="preview-art">
                {theme.layout.rating !== "off" && (
                  <span className="preview-rating">
                    {ratingBadge(ratings, theme.layout.rating)}
                  </span>
                )}
              </span>
              <span className="preview-title">{title}</span>
            </span>
          ))}
        </span>
        <span className="preview-chips">
          <span className="preview-chip" data-active>
            All
          </span>
          <span className="preview-chip">Unwatched</span>
          <span className="preview-state preview-success">Available</span>
          <span className="preview-state preview-danger">Failed</span>
        </span>
      </div>
    </div>
  );
}
