import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { message } from "@foxytail/features";
import type { components } from "@foxytail/contracts";
import { ActionForm } from "./ActionForm";
import { Spinner } from "./Spinner";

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
        const links = await api.request<Links>(`/api/v1/movies/${id}/metadata-links`);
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
      <div>
        <p role="alert">{error}</p>
        <button type="button" onClick={() => setAttempt((value) => value + 1)}>
          Retry
        </button>
      </div>
    );
  if (!links) return <Spinner label="Loading metadata links" />;
  return (
    <section>
      <h3>Metadata providers</h3>
      <div className="actions">
        {links.tmdb_id && (
          <a
            href={`https://www.themoviedb.org/movie/${encodeURIComponent(links.tmdb_id)}`}
            target="_blank"
            rel="noreferrer"
          >
            TMDB
          </a>
        )}
        {links.imdb_id && (
          <a
            href={`https://www.imdb.com/title/${encodeURIComponent(links.imdb_id)}/`}
            target="_blank"
            rel="noreferrer"
          >
            IMDb
          </a>
        )}
        {!links.manual && <span>Automatic matching</span>}
      </div>
      <ActionForm
        key={`${links.manual}:${links.tmdb_id}:${links.imdb_id}`}
        label="Save links"
        success="Saved."
        disabled={resetting}
        action={async (data) => {
          const tmdb_id = String(data.get("tmdb_id") ?? "").trim() || null;
          const imdb_id = String(data.get("imdb_id") ?? "").trim() || null;
          if (!tmdb_id && !imdb_id) throw new Error("Enter a TMDB or IMDb ID.");
          await api.request(`/api/v1/movies/${id}/metadata-links`, "PUT", { tmdb_id, imdb_id });
          setLinks({ tmdb_id, imdb_id, manual: true });
          await onRefresh();
        }}
      >
        <label className="full-width">
          TMDB ID
          <input
            name="tmdb_id"
            defaultValue={links.tmdb_id ?? ""}
            pattern="[1-9][0-9]{0,9}"
            maxLength={10}
            inputMode="numeric"
            autoComplete="off"
          />
        </label>
        <label className="full-width">
          IMDb ID
          <input
            name="imdb_id"
            defaultValue={links.imdb_id ?? ""}
            pattern="tt[0-9]{7,10}"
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
                await api.request(`/api/v1/movies/${id}/metadata-links`, "DELETE");
                setLinks(await api.request<Links>(`/api/v1/movies/${id}/metadata-links`));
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
