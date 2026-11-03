import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AcquisitionImport } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import "./import-review.css";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";

export function ImportReview({
  api,
  integration,
  nzo,
  libraries,
  run,
  changed,
}: {
  api: Api;
  integration: string;
  nzo: string;
  libraries: Library[];
  run: (work: () => Promise<void>) => Promise<void>;
  changed: () => Promise<void>;
}) {
  const model = useMemo(
    () => new AcquisitionImport(api, integration, nzo),
    [api, integration, nzo],
  );
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const destination = libraries.find((library) => library.id === state.review?.library_id);
  useEffect(() => {
    void run(() => model.load().then(() => undefined));
    return () => model.clear();
  }, [model, run]);
  const { review, busy } = state;
  return (
    <div aria-busy={busy}>
      <div className="section-heading">
        {review && (
          <div className="import-review-destination">
            <span className="muted">Library</span>
            <strong>{destination?.name ?? "Library unavailable"}</strong>
          </div>
        )}
        <button
          className="icon-button"
          aria-label="Refresh import review"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await model.load();
            })
          }
        >
          <Icon name="refresh" />
        </button>
      </div>
      {busy && !review && <Spinner label="Loading import review" />}
      {review && (
        <form
          className="import-review"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              if (await model.submit(destination?.id ?? "")) await changed();
            });
          }}
        >
          {review.can_reinspect && (
            <details>
              <summary>Reinspect files</summary>
              <p>This discards the current approval and checks the source files again.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (await model.reinspect()) await changed();
                  })
                }
              >
                Reinspect files
              </button>
            </details>
          )}
          {!!review.episodes.length && (
            <ul className="import-review-episodes">
              {review.episodes.map((episode) => (
                <li key={`${episode.season}:${episode.episode}`}>
                  {review.episode_numbering === "season" ? `Season ${episode.season}, ` : ""}Episode{" "}
                  {episode.episode}
                  {episode.title ? `: ${episode.title}` : ""}
                </li>
              ))}
            </ul>
          )}
          <ul className="import-review-files">
            {review.files.map((file) => {
              const draft = state.files.find((value) => value.index === file.file_index)!;
              return (
                <li key={file.file_index}>
                  <div className="import-review-file-info">
                    <label className="import-review-checkbox">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        disabled={busy}
                        onChange={(event) =>
                          model.edit(file.file_index, { selected: event.target.checked })
                        }
                      />
                      <span>{file.path}</span>
                    </label>
                    {file.claims.title && <span>{file.claims.title}</span>}
                    <span className="import-review-duration">
                      {file.claims.duration < 60
                        ? "Less than a minute"
                        : `${Math.round(file.claims.duration / 60)} min`}
                    </span>
                    {!!file.subtitles.length && (
                      <ul className="import-review-subtitles">
                        {file.subtitles.map((subtitle) => (
                          <li key={subtitle.path}>{subtitle.path}</li>
                        ))}
                      </ul>
                    )}
                    {!!file.metadata_files?.length && (
                      <details>
                        <summary>Metadata files</summary>
                        <ul className="import-review-subtitles">
                          {file.metadata_files.map((metadata) => (
                            <li key={metadata.path}>{metadata.path}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                  {draft.members ? (
                    <div className="import-review-numbering">
                      {draft.members.map((member, index) => (
                        <label
                          className="import-review-checkbox"
                          key={`${member.season}:${member.number}`}
                        >
                          <input
                            type="checkbox"
                            checked={member.selected}
                            disabled={busy || !draft.selected}
                            onChange={(event) =>
                              model.edit(file.file_index, {
                                members: draft.members!.map((entry, i) =>
                                  i === index
                                    ? { ...entry, selected: event.target.checked }
                                    : entry,
                                ),
                              })
                            }
                          />
                          <span>
                            Season {member.season}, Episode {member.number}
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    review.episode_numbering && (
                      <div className="import-review-numbering">
                        {review.episode_numbering === "season" && (
                          <label className="import-review-season">
                            Season
                            <input
                              type="number"
                              min={0}
                              max={1000}
                              value={draft.season}
                              required
                              disabled={busy || !draft.selected}
                              onChange={(event) =>
                                model.edit(file.file_index, { season: event.target.value })
                              }
                            />
                          </label>
                        )}
                        <label>
                          {review.episode_numbering === "absolute"
                            ? "Absolute episodes"
                            : "Episodes"}
                          <input
                            value={draft.episodes}
                            required
                            disabled={busy || !draft.selected}
                            maxLength={1000}
                            pattern="[1-9][0-9]{0,4}(\s*,\s*[1-9][0-9]{0,4})*"
                            onChange={(event) =>
                              model.edit(file.file_index, { episodes: event.target.value })
                            }
                          />
                        </label>
                      </div>
                    )
                  )}
                </li>
              );
            })}
          </ul>
          {review.episode_numbering && state.files.some((file) => !file.members) && (
            <p>Separate episode numbers with commas.</p>
          )}
          <div className="import-review-confirmation">
            <label className="import-review-checkbox">
              <input
                type="checkbox"
                required
                disabled={busy}
                checked={state.confirmed}
                onChange={(event) => model.confirm(event.target.checked)}
              />
              <span>
                {review.episode_numbering
                  ? "These files match the requested episodes"
                  : "These files match the requested title"}
              </span>
            </label>
            <button
              className="primary"
              disabled={
                busy ||
                !state.confirmed ||
                !state.files.some((file) => file.selected) ||
                !destination
              }
            >
              Import files
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
