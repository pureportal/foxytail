import { useEffect, useState } from "react";
import { allPages, get_movie_metadata_links, list_integrations, type Api } from "@foxytail/sdk";
import type { DiscoverVersion, Movie } from "@foxytail/contracts";
import { heldVersions, message, requestFromProvider } from "@foxytail/features";
import { RequestVersions } from "./RequestVersions";
import { ErrorNotice } from "./Notices";

type Source = { integration: string; tmdb: string };

export function useMovieVersionSource(
  api: Api,
  movie: string | null,
  run: (work: () => Promise<void>) => Promise<void>,
) {
  const [source, setSource] = useState<Source | null>();
  useEffect(() => {
    if (!movie) {
      setSource(null);
      return;
    }
    let active = true;
    let loaded: Source | null = null;
    setSource(undefined);
    void run(async () => {
      const [links, integrations] = await Promise.all([
        get_movie_metadata_links(api, { id: movie }),
        allPages((query) => list_integrations(api, query)),
      ]);
      const tmdb = integrations.find((entry) => entry.kind === "tmdb" && entry.enabled);
      if (links.tmdbId && tmdb) loaded = { integration: tmdb.id, tmdb: links.tmdbId };
    }).then(() => active && setSource(loaded));
    return () => {
      active = false;
    };
  }, [api, movie, run]);
  return source;
}

export function MovieVersionRequest({
  api,
  movie,
  source,
  resolutions,
}: {
  api: Api;
  movie: Movie;
  source: Source;
  resolutions: readonly number[];
}) {
  const [requested, setRequested] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const versions: DiscoverVersion[] = [
    ...heldVersions(resolutions),
    ...requested.map((resolution) => ({ resolution, held: false, request: null })),
  ];
  const request = (resolution: number) => {
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        await requestFromProvider(
          api,
          {
            integration: source.integration,
            reference: { entity: "movie", id: source.tmdb, locale: "en-US" },
            kind: "movie",
            scope: { type: "title" },
            protected: movie.protected,
            languages: [],
            resolution,
          },
          { language: "" },
        );
        setRequested((current) => [...current, resolution]);
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  return (
    <>
      <RequestVersions versions={versions} skip={[]} busy={busy} request={request} />
      {problem !== "" && <ErrorNotice message={problem} dismiss={() => setProblem("")} />}
    </>
  );
}
