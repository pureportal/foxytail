import type { Library, PlaylistCondition, SmartPlaylistRules } from "@foxytail/contracts";
import { playlistCondition, playlistCreditRoles, playlistRuleFields } from "@foxytail/features";

export function PlaylistRulesEditor({
  value,
  change,
  libraries,
  librariesLoaded,
  librariesLoading,
  refreshLibraries,
  disabled,
}: {
  value: SmartPlaylistRules;
  change: (value: SmartPlaylistRules) => void;
  libraries: Library[];
  librariesLoaded: boolean;
  librariesLoading: boolean;
  refreshLibraries: () => void;
  disabled: boolean;
}) {
  function update(index: number, condition: PlaylistCondition) {
    change({
      ...value,
      conditions: value.conditions.map((current, position) =>
        position === index ? condition : current,
      ),
    });
  }
  return (
    <fieldset className="playlist-rules" disabled={disabled}>
      <legend>Rules</legend>
      <label>
        Match
        <select
          value={value.mode}
          onChange={(event) =>
            change({ ...value, mode: event.target.value as SmartPlaylistRules["mode"] })
          }
        >
          <option value="all">All rules</option>
          <option value="any">Any rule</option>
        </select>
      </label>
      {value.conditions.map((condition, index) => (
        <fieldset className="playlist-rule" key={index}>
          <legend>Rule {index + 1}</legend>
          <label>
            Field
            <select
              value={condition.field}
              onChange={(event) =>
                update(index, playlistCondition(event.target.value as PlaylistCondition["field"]))
              }
            >
              {playlistRuleFields.map((field) => (
                <option key={field.id} value={field.id}>
                  {field.label}
                </option>
              ))}
            </select>
          </label>
          {(condition.field === "title" ||
            condition.field === "artist" ||
            condition.field === "album") && (
            <label>
              Contains
              <input
                required
                maxLength={200}
                value={condition.contains}
                onChange={(event) => update(index, { ...condition, contains: event.target.value })}
              />
            </label>
          )}
          {condition.field === "artist" && (
            <label>
              Credit role
              <select
                value={condition.role ?? ""}
                onChange={(event) =>
                  update(index, {
                    ...condition,
                    role: (event.target.value as typeof condition.role) || null,
                  })
                }
              >
                {playlistCreditRoles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {condition.field === "library" && (
            <div className="stable-slot">
              <label data-shown={librariesLoaded || librariesLoading || undefined}>
                Library
                <select
                  required
                  disabled={!librariesLoaded}
                  value={condition.id}
                  onChange={(event) => update(index, { ...condition, id: event.target.value })}
                >
                  <option value="">
                    {librariesLoading
                      ? "Loading libraries"
                      : libraries.length
                        ? "Choose library"
                        : "No music libraries"}
                  </option>
                  {libraries.map((library) => (
                    <option key={library.id} value={library.id}>
                      {library.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                data-shown={(!librariesLoaded && !librariesLoading) || undefined}
                onClick={refreshLibraries}
              >
                Load libraries
              </button>
            </div>
          )}
          {condition.field === "year" && (
            <>
              <label>
                From year
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={condition.from ?? ""}
                  onChange={(event) =>
                    update(index, {
                      ...condition,
                      from: event.target.value === "" ? null : Number(event.target.value),
                    })
                  }
                />
              </label>
              <label>
                To year
                <input
                  type="number"
                  min={condition.from ?? 1}
                  max={9999}
                  value={condition.to ?? ""}
                  onChange={(event) =>
                    update(index, {
                      ...condition,
                      to: event.target.value === "" ? null : Number(event.target.value),
                    })
                  }
                />
              </label>
            </>
          )}
          <button
            type="button"
            aria-label={`Remove rule ${index + 1}`}
            disabled={value.conditions.length === 1}
            onClick={() =>
              change({
                ...value,
                conditions: value.conditions.filter((_, position) => position !== index),
              })
            }
          >
            Remove
          </button>
        </fieldset>
      ))}

      <button
        type="button"
        disabled={value.conditions.length === 16}
        onClick={() =>
          change({ ...value, conditions: [...value.conditions, playlistCondition("title")] })
        }
      >
        Add rule
      </button>
    </fieldset>
  );
}
