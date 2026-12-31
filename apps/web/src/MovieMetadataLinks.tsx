import { useEffect, useState } from "react";
import {
  reset_movie_metadata_links,
  update_movie_metadata_links,
  get_movie_metadata_links,
  type Api,
} from "@foxytail/sdk";
import {
  imdbIdPattern,
  message,
  movieMetadataLinkUrls,
  movieMetadataLinksInput,
  tmdbIdPattern,
} from "@foxytail/features";
import type { components } from "@foxytail/contracts";
import { ActionForm } from "./ActionForm";
import { SectionSpinner } from "./Spinner";

type Links = components["schemas"]["MovieMetadataLinks"];

export function MovieMetadataLinks({
  api,
  id,
  run,
  onRefresh,
}: {
  api: Api;
  id: string;
  run: (work: () => Promise<void>) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [links, setLinks] = useState<Links | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [resetting, setResetting] = useState(false);
  useEffect(() => {
    let disposed = false;
    setError("");
    void run(async () => {
      try {
        const links = await get_movie_metadata_links(api, { id });
        if (!disposed) setLinks(links);
      } catch (error) {
        if (!disposed) setError(message(error));
      }
    });
    return () => {
      disposed = true;
    };
  }, [api, id, run, attempt]);

  if (error)
    return (
      <div className="metadata-links">
        <p role="alert">{error}</p>
        <button type="button" onClick={() => setAttempt((value) => value + 1)}>
          Retry
        </button>
      </div>
    );
  if (!links)
    return (
      <div className="metadata-links">
        <SectionSpinner label="Loading metadata links" />
      </div>
    );
  return (
    <section className="metadata-links">
      <h3>Metadata providers</h3>
      <div className="actions">
        {movieMetadataLinkUrls(links).map((link) => (
          <a key={link.label} href={link.url} target="_blank" rel="noreferrer">
            {link.label}
          </a>
        ))}
        {!links.manual && <span>Automatic matching</span>}
      </div>
      <ActionForm
        key={`${links.manual}:${links.tmdbId}:${links.imdbId}`}
        label="Save links"
        success="Saved."
        disabled={resetting}
        action={async (data) => {
          const input = movieMetadataLinksInput(
            String(data.get("tmdb_id") ?? ""),
            String(data.get("imdb_id") ?? ""),
          );
          await update_movie_metadata_links(api, { id }, input);
          setLinks({ ...input, manual: true });
          await onRefresh();
        }}
      >
        <label className="full-width">
          TMDB ID
          <input
            name="tmdb_id"
            defaultValue={links.tmdbId ?? ""}
            pattern={tmdbIdPattern}
            maxLength={10}
            inputMode="numeric"
            autoComplete="off"
          />
        </label>
        <label className="full-width">
          IMDb ID
          <input
            name="imdb_id"
            defaultValue={links.imdbId ?? ""}
            pattern={imdbIdPattern}
            maxLength={12}
            placeholder="tt0133093"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      </ActionForm>
      {links.manual && (
        <button
          type="button"
          disabled={resetting}
          onClick={() =>
            void run(async () => {
              setResetting(true);
              try {
                await reset_movie_metadata_links(api, { id });
                setLinks(await get_movie_metadata_links(api, { id }));
                await onRefresh();
              } finally {
                setResetting(false);
              }
            })
          }
        >
          Use automatic matching
        </button>
      )}
    </section>
  );
}
