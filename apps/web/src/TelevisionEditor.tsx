import { useRef, useState, useEffect, useSyncExternalStore } from "react";
import {
  TelevisionLibrary,
  expectedEpisode,
  orderEntry,
  episodeChoiceLabel,
} from "@foxytail/features";
import type {
  TelevisionExpectedCatalog,
  TelevisionOrderDefinition,
  TelevisionHistoryPage,
} from "@foxytail/contracts";
import { useConfirm } from "./Confirmation";

type Draft =
  | { kind: "order"; id: string | null; value: TelevisionOrderDefinition }
  | { kind: "expected"; value: TelevisionExpectedCatalog };
export function TelevisionEditor({
  model,
  run,
}: {
  model: TelevisionLibrary;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [draft, setDraft] = useState<Draft | null>(null);
  const epoch = useRef(0);
  const [season, setSeason] = useState("");
  const [number, setNumber] = useState("");
  const [absolute, setAbsolute] = useState("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [special, setSpecial] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [visible, setVisible] = useState(50);
  const [choicePage, setChoicePage] = useState(0);
  const [history, setHistory] = useState<TelevisionHistoryPage | null>(null);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  function clearEntry() {
    setSeason("");
    setNumber("");
    setAbsolute("");
    setTitle("");
    setDate("");
    setSpecial(false);
    setMembers([]);
    setEditing(null);
  }
  async function open(id: string | null) {
    const generation = ++epoch.current;
    setHistory(null);
    clearEntry();
    setChoicePage(0);
    const value = id ? await model.definition(id) : { name: "", revision: 0, entries: [] };
    if (generation !== epoch.current || !value) return;
    setDraft({ kind: "order", id, value });
    setVisible(50);
    await model.choices();
  }
  return (
    <section aria-label="Series catalog editing">
      <div className="row">
        <button disabled={state.loading} onClick={() => void run(() => open(null))}>
          Create episode order
        </button>
        {state.orders.map((order) => (
          <button
            key={order.id}
            disabled={state.loading}
            onClick={() => void run(() => open(order.id))}
          >
            Edit {order.name}
          </button>
        ))}
        <button
          disabled={state.loading}
          onClick={() =>
            void run(async () => {
              const generation = ++epoch.current;
              setHistory(null);
              const value = await model.expected();
              if (generation === epoch.current && value) {
                clearEntry();
                setDraft({ kind: "expected", value });
                setVisible(50);
              }
            })
          }
        >
          Expected episodes
        </button>
      </div>
      {draft && (
        <form
          aria-label={draft.kind === "order" ? "Episode order" : "Expected episodes"}
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              if (draft.kind === "order") await model.saveOrder(draft.id, draft.value);
              else await model.saveExpected(draft.value);
              setDraft(null);
            });
          }}
        >
          <h3>{draft.kind === "order" ? "Episode order" : "Expected episodes"}</h3>
          {draft.kind === "order" && (
            <label>
              Order name
              <input
                value={draft.value.name}
                required
                maxLength={300}
                onChange={(event) =>
                  setDraft({ ...draft, value: { ...draft.value, name: event.target.value } })
                }
              />
            </label>
          )}
          <div className="row">
            <label>
              Season
              <input
                type="number"
                min={0}
                max={10000}
                value={season}
                onChange={(event) => setSeason(event.target.value)}
              />
            </label>
            <label>
              Episode
              <input
                type="number"
                min={1}
                max={10000}
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            </label>
            {draft.kind === "expected" && (
              <label>
                Absolute episode
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={absolute}
                  onChange={(event) => setAbsolute(event.target.value)}
                />
              </label>
            )}
            <label>
              Episode title
              <input
                value={title}
                maxLength={300}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            {draft.kind === "expected" ? (
              <label>
                Air date
                <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              </label>
            ) : (
              <label>
                <input
                  type="checkbox"
                  checked={special}
                  onChange={(event) => setSpecial(event.target.checked)}
                />
                Skip in next-up
              </label>
            )}
          </div>
          {draft.kind === "order" && (
            <fieldset>
              <legend>Library episodes</legend>
              {state.choices.slice(choicePage * 50, (choicePage + 1) * 50).map((choice) => (
                <label key={choice.id}>
                  <input
                    type="checkbox"
                    checked={members.includes(choice.id)}
                    onChange={(event) =>
                      setMembers(
                        event.target.checked
                          ? [...members, choice.id]
                          : members.filter((id) => id !== choice.id),
                      )
                    }
                  />
                  {episodeChoiceLabel(choice)}
                </label>
              ))}
              <button
                type="button"
                disabled={choicePage === 0 || state.loading}
                onClick={() => setChoicePage((value) => value - 1)}
              >
                Previous library episodes
              </button>
              {((choicePage + 1) * 50 < state.choices.length || state.choiceCursor) && (
                <button
                  type="button"
                  disabled={state.loading}
                  onClick={() =>
                    void run(async () => {
                      if ((choicePage + 1) * 50 >= state.choices.length) await model.moreChoices();
                      setChoicePage((value) => value + 1);
                    })
                  }
                >
                  Next library episodes
                </button>
              )}
            </fieldset>
          )}
          <button
            type="button"
            disabled={state.loading}
            onClick={() =>
              void run(async () => {
                if (draft.kind === "order") {
                  const entry = orderEntry(season, number, title, special, members);
                  const entries = [...draft.value.entries];
                  if (editing == null) entries.push(entry);
                  else entries[editing] = { ...entry, id: entries[editing]!.id };
                  setDraft({ ...draft, value: { ...draft.value, entries } });
                } else {
                  const entry = expectedEpisode(season, number, absolute, title, date);
                  const episodes = [...draft.value.episodes];
                  if (editing == null) episodes.push(entry);
                  else episodes[editing] = entry;
                  setDraft({ ...draft, value: { ...draft.value, episodes } });
                }
                clearEntry();
              })
            }
          >
            {editing == null ? "Add episode" : "Update episode"}
          </button>
          <ol className="rows">
            {(draft.kind === "order" ? draft.value.entries : draft.value.episodes)
              .slice(0, visible)
              .map((entry, index) => (
                <li key={index}>
                  <span>
                    {entry.number == null
                      ? `Episode ${"absolute_number" in entry ? entry.absolute_number : ""}`
                      : `S${entry.season} E${entry.number}`}
                    {entry.title ? ` · ${entry.title}` : ""}
                  </span>
                  {"episode_ids" in entry && (
                    <span>{entry.episode_ids.length} library episodes</span>
                  )}
                  {"air_date" in entry && entry.air_date && <span>{entry.air_date}</span>}
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(index);
                      setSeason(entry.season?.toString() ?? "");
                      setNumber(entry.number?.toString() ?? "");
                      setTitle(entry.title ?? "");
                      if ("episode_ids" in entry) {
                        setMembers(entry.episode_ids);
                        setSpecial(entry.special);
                      } else {
                        setAbsolute(entry.absolute_number?.toString() ?? "");
                        setDate(entry.air_date ?? "");
                      }
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (draft.kind === "order")
                        setDraft({
                          ...draft,
                          value: {
                            ...draft.value,
                            entries: draft.value.entries.filter((_, i) => i !== index),
                          },
                        });
                      else
                        setDraft({
                          ...draft,
                          value: {
                            ...draft.value,
                            episodes: draft.value.episodes.filter((_, i) => i !== index),
                          },
                        });
                      clearEntry();
                    }}
                  >
                    Remove
                  </button>
                  {draft.kind === "order" && (
                    <>
                      {([-1, 1] as const).map((direction) => (
                        <button
                          type="button"
                          key={direction}
                          disabled={
                            index + direction < 0 || index + direction >= draft.value.entries.length
                          }
                          onClick={() => {
                            const entries = [...draft.value.entries];
                            [entries[index], entries[index + direction]] = [
                              entries[index + direction]!,
                              entries[index]!,
                            ];
                            setDraft({ ...draft, value: { ...draft.value, entries } });
                            clearEntry();
                          }}
                        >
                          {direction === -1 ? "Move up" : "Move down"}
                        </button>
                      ))}
                    </>
                  )}
                </li>
              ))}
          </ol>
          {(draft.kind === "order" ? draft.value.entries.length : draft.value.episodes.length) >
            visible && (
            <button type="button" onClick={() => setVisible((value) => value + 50)}>
              More entries
            </button>
          )}
          <button
            disabled={state.loading || (draft.kind === "order" && !draft.value.entries.length)}
          >
            Save {draft.kind === "order" ? "order" : "expected episodes"}
          </button>
          <button
            type="button"
            onClick={() => {
              epoch.current++;
              setDraft(null);
            }}
          >
            Cancel
          </button>
          {(draft.kind === "expected" || draft.id) && (
            <>
              <button
                type="button"
                disabled={state.loading}
                onClick={() =>
                  void run(async () => {
                    const generation = epoch.current;
                    const page = await model.history(draft.kind === "order" ? draft.id : null);
                    if (generation === epoch.current) setHistory(page);
                  })
                }
              >
                History
              </button>
              {history?.items.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  disabled={state.loading}
                  onClick={() =>
                    void run(async () => {
                      if (
                        !(await confirm(
                          draft.kind === "order"
                            ? "Restore this episode order for everyone using it?"
                            : "Restore the expected episode list?",
                        ))
                      )
                        return;
                      await model.restore(
                        draft.kind === "order" ? draft.id : null,
                        entry.id,
                        draft.value.revision,
                      );
                      setDraft(null);
                    })
                  }
                >
                  Restore {new Date(entry.changed_at).toLocaleString()}
                </button>
              ))}
              {history?.next_cursor && (
                <button
                  type="button"
                  disabled={state.loading}
                  onClick={() =>
                    void run(async () => {
                      const generation = epoch.current;
                      const page = await model.history(
                        draft.kind === "order" ? draft.id : null,
                        history.next_cursor!,
                      );
                      if (generation === epoch.current)
                        setHistory({ ...page, items: [...history.items, ...page.items] });
                    })
                  }
                >
                  More history
                </button>
              )}
            </>
          )}
          {draft.kind === "order" && draft.id && (
            <button
              type="button"
              disabled={state.loading}
              onClick={() =>
                void run(async () => {
                  if (
                    !(await confirm(`${draft.value.name} will be removed.`, "Delete episode order"))
                  )
                    return;
                  await model.deleteOrder(draft.id!);
                  setDraft(null);
                })
              }
            >
              Delete order
            </button>
          )}
        </form>
      )}
    </section>
  );
}
