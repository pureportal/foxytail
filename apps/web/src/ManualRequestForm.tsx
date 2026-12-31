import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  bookRequestLanguages,
  isBookKind,
  languageTag,
  type ManualRequestDraft,
  type ManualRequestKind,
  type ManualEpisodeNumbering,
  type ManualRequestExtent,
} from "@foxytail/features";
import { ErrorNotice } from "./ErrorNotice";
import { LanguageChoices } from "./LanguageChoices";
import { StableLabel } from "./StableLabel";

export function ManualRequestForm({
  model,
  run,
  created,
}: {
  model: ManualRequestDraft;
  run: (work: () => Promise<void>) => Promise<void>;
  created: () => Promise<void>;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const wanted = useMemo(() => navigator.languages.map(languageTag), []);
  const choices = useMemo(() => bookRequestLanguages(null, null, wanted), [wanted]);
  useEffect(() => {
    if (!model.getSnapshot().languages.length)
      model.setLanguages(wanted.filter(Boolean).slice(0, 1));
  }, [model, wanted]);
  const episodic = state.kind === "series" || state.kind === "anime";
  const seasonal = state.kind === "series" || state.numbering === "season";
  return (
    <section className="request-panel" aria-busy={state.busy}>
      <form
        aria-label="Request a title"
        data-unsaved={Boolean(state.title.trim()) || undefined}
        className="manual-request-fields"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            if (await model.submit()) await created();
          });
        }}
      >
        <label className="request-title-field">
          Title
          <input
            name="title"
            maxLength={300}
            required
            value={state.title}
            disabled={state.busy}
            onChange={(event) => model.setTitle(event.target.value)}
          />
        </label>
        <label className="request-kind-field">
          Type
          <select
            name="kind"
            value={state.kind}
            disabled={state.busy}
            onChange={(event) => model.setKind(event.target.value as ManualRequestKind)}
          >
            <option value="movie">Movie</option>
            <option value="series">Series</option>
            <option value="anime">Anime</option>
            <option value="music">Album</option>
            <option value="book">Book</option>
            <option value="children">Children's book</option>
            <option value="comic">Comic</option>
            <option value="manga">Manga</option>
          </select>
        </label>
        {isBookKind(state.kind) && (
          <LanguageChoices
            choices={choices}
            chosen={state.languages}
            disabled={state.busy}
            onChange={(languages) => model.setLanguages(languages)}
          />
        )}
        {state.kind === "anime" && (
          <label className="request-numbering-field">
            Numbering
            <select
              value={state.numbering}
              disabled={state.busy}
              onChange={(event) => model.setNumbering(event.target.value as ManualEpisodeNumbering)}
            >
              <option value="absolute">Absolute</option>
              <option value="season">Season</option>
            </select>
          </label>
        )}
        {episodic && (
          <>
            {seasonal && (
              <label className="request-extent-field">
                Scope
                <select
                  value={state.extent}
                  disabled={state.busy}
                  onChange={(event) => model.setExtent(event.target.value as ManualRequestExtent)}
                >
                  <option value="episode">Episode</option>
                  <option value="season">Season</option>
                </select>
              </label>
            )}
            {seasonal && (
              <label>
                Season
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  required
                  value={state.season}
                  disabled={state.busy}
                  onChange={(event) => model.setSeason(event.target.value)}
                />
              </label>
            )}
            {seasonal && state.extent === "season" ? (
              <div className="request-episode-list-field">
                <label>
                  Episodes
                  <input
                    required
                    maxLength={60000}
                    value={state.episodes}
                    disabled={state.busy}
                    aria-describedby="manual-request-episodes-format"
                    onChange={(event) => model.setEpisodes(event.target.value)}
                  />
                </label>
                <span id="manual-request-episodes-format">
                  Numbers or ranges, such as 1-12, 14.
                </span>
              </div>
            ) : (
              <label>
                Episode
                <input
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  required
                  value={state.episode}
                  disabled={state.busy}
                  onChange={(event) => model.setEpisode(event.target.value)}
                />
              </label>
            )}
          </>
        )}
        <div className="form-actions">
          <button className="primary" disabled={!state.canSubmit}>
            <StableLabel
              value={state.busy ? "Requesting…" : "Request"}
              options={["Request", "Requesting…"]}
            />
          </button>
          {state.scopeError && <span role="alert">{state.scopeError}</span>}
        </div>
        {state.error && <ErrorNotice message={state.error} />}
      </form>
    </section>
  );
}
