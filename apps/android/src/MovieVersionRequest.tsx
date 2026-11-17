import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { DiscoverVersion, Integration, Movie } from "@foxytail/contracts";
import { heldVersions, message, requestFromProvider } from "@foxytail/features";
import { useStyles } from "./controls";
import { RequestVersions } from "./RequestVersions";
import { Text } from "./ThemedText";

type Source = { integration: string; tmdb: string };

export function MovieVersionRequest({
  api,
  movie,
  resolutions,
  run,
}: {
  api: Api;
  movie: Movie;
  resolutions: readonly number[];
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [source, setSource] = useState<Source | null>(null);
  const [requested, setRequested] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let active = true;
    setSource(null);
    setRequested([]);
    void run(async () => {
      const [links, integrations] = await Promise.all([
        api.request<{ tmdb_id?: string | null }>(`/api/v1/movies/${movie.id}/metadata-links`),
        api.request<Integration[]>("/api/v1/integrations"),
      ]);
      const tmdb = integrations.find((entry) => entry.kind === "tmdb" && entry.enabled);
      if (active && links.tmdb_id && tmdb) setSource({ integration: tmdb.id, tmdb: links.tmdb_id });
    });
    return () => {
      active = false;
    };
  }, [api, movie.id, run]);
  if (!source) return null;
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
      {problem !== "" && (
        <Text accessibilityRole="alert" style={styles.error}>
          {problem}
        </Text>
      )}
    </>
  );
}
