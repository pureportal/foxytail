import { showDialog } from "./ConfirmDialog";
import { Text } from "./ThemedText";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FlatList, TextInput, View, Platform } from "react-native";
import {
  TelevisionLibrary,
  episodeChoiceLabel,
  expectedEpisode,
  orderEntry,
} from "@foxytail/features";
import type {
  TelevisionExpectedCatalog,
  TelevisionExpectedEpisode,
  TelevisionOrderDefinition,
  TelevisionOrderEntry,
  TelevisionHistoryPage,
} from "@foxytail/contracts";
import { Button, useStyles } from "./controls";

type Draft =
  | { kind: "order"; id: string | null; value: TelevisionOrderDefinition }
  | { kind: "expected"; value: TelevisionExpectedCatalog };
export function TelevisionEditor({
  model,
  run,
  close,
}: {
  model: TelevisionLibrary;
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const epoch = useRef(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [season, setSeason] = useState("");
  const [number, setNumber] = useState("");
  const [absolute, setAbsolute] = useState("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [special, setSpecial] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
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
    const value = id ? await model.definition(id) : { name: "", revision: 0, entries: [] };
    if (generation !== epoch.current || !value) return;
    await model.choices();
    if (generation !== epoch.current) return;
    clearEntry();
    setChoicePage(0);
    setDraft({ kind: "order", id, value });
  }
  const entries: (TelevisionOrderEntry | TelevisionExpectedEpisode)[] = draft
    ? draft.kind === "order"
      ? draft.value.entries
      : draft.value.episodes
    : [];
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      data={entries}
      keyExtractor={(_, index) => index.toString()}
      ListHeaderComponent={
        <>
          <Button preferredFocus icon="back" title="Back to episodes" action={close} />
          <Button
            title="Create episode order"
            disabled={state.loading}
            action={() => void run(() => open(null))}
          />
          {state.orders.map((order) => (
            <Button
              key={order.id}
              title={`Edit ${order.name}`}
              disabled={state.loading}
              action={() => void run(() => open(order.id))}
            />
          ))}
          <Button
            title="Expected episodes"
            disabled={state.loading}
            action={() =>
              void run(async () => {
                const generation = ++epoch.current;
                setHistory(null);
                const value = await model.expected();
                if (generation === epoch.current && value) {
                  clearEntry();
                  setDraft({ kind: "expected", value });
                }
              })
            }
          />
          {draft && (
            <View style={styles.form}>
              <Text style={styles.heading}>
                {draft.kind === "order" ? "Episode order" : "Expected episodes"}
              </Text>
              {draft.kind === "order" && (
                <>
                  <Text style={styles.text}>Order name</Text>
                  <TextInput
                    style={styles.input}
                    accessibilityLabel="Order name"
                    value={draft.value.name}
                    maxLength={300}
                    onChangeText={(name) => setDraft({ ...draft, value: { ...draft.value, name } })}
                  />
                </>
              )}
              <Text style={styles.text}>Season</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="Season"
                value={season}
                onChangeText={setSeason}
                keyboardType="number-pad"
              />
              <Text style={styles.text}>Episode</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="Episode"
                value={number}
                onChangeText={setNumber}
                keyboardType="number-pad"
              />
              {draft.kind === "expected" && (
                <>
                  <Text style={styles.text}>Absolute episode</Text>
                  <TextInput
                    style={styles.input}
                    accessibilityLabel="Absolute episode"
                    value={absolute}
                    onChangeText={setAbsolute}
                    keyboardType="number-pad"
                  />
                </>
              )}
              <Text style={styles.text}>Episode title</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="Episode title"
                value={title}
                onChangeText={setTitle}
                maxLength={300}
              />
              {draft.kind === "expected" ? (
                <>
                  <Text style={styles.text}>Air date (YYYY-MM-DD)</Text>
                  <TextInput
                    style={styles.input}
                    accessibilityLabel="Air date"
                    value={date}
                    onChangeText={setDate}
                    maxLength={10}
                  />
                </>
              ) : (
                <>
                  <Button
                    title="Skip in next-up"
                    selected={special}
                    action={() => setSpecial((value) => !value)}
                  />
                  <Text style={styles.heading}>Library episodes</Text>
                  {state.choices.slice(choicePage * 50, (choicePage + 1) * 50).map((choice) => (
                    <Button
                      key={choice.id}
                      title={episodeChoiceLabel(choice)}
                      selected={members.includes(choice.id)}
                      action={() =>
                        setMembers(
                          members.includes(choice.id)
                            ? members.filter((id) => id !== choice.id)
                            : [...members, choice.id],
                        )
                      }
                    />
                  ))}
                  <View style={styles.row}>
                    <Button
                      title="Previous library episodes"
                      disabled={choicePage === 0 || state.loading}
                      action={() => setChoicePage((value) => value - 1)}
                    />
                    <Button
                      title="Next library episodes"
                      disabled={
                        state.loading ||
                        ((choicePage + 1) * 50 >= state.choices.length && !state.choiceCursor)
                      }
                      action={() =>
                        void run(async () => {
                          if ((choicePage + 1) * 50 >= state.choices.length)
                            await model.moreChoices();
                          setChoicePage((value) => value + 1);
                        })
                      }
                    />
                  </View>
                </>
              )}
              <Button
                title={editing == null ? "Add episode" : "Update episode"}
                disabled={state.loading}
                action={() =>
                  void run(async () => {
                    if (draft.kind === "order") {
                      const entry = orderEntry(season, number, title, special, members),
                        next = [...draft.value.entries];
                      if (editing == null) next.push(entry);
                      else next[editing] = { ...entry, id: next[editing]!.id };
                      setDraft({ ...draft, value: { ...draft.value, entries: next } });
                    } else {
                      const entry = expectedEpisode(season, number, absolute, title, date),
                        next = [...draft.value.episodes];
                      if (editing == null) next.push(entry);
                      else next[editing] = entry;
                      setDraft({ ...draft, value: { ...draft.value, episodes: next } });
                    }
                    clearEntry();
                  })
                }
              />
              <Button
                title={draft.kind === "order" ? "Save order" : "Save expected episodes"}
                disabled={state.loading || (draft.kind === "order" && !draft.value.entries.length)}
                action={() =>
                  void run(async () => {
                    if (draft.kind === "order") await model.saveOrder(draft.id, draft.value);
                    else await model.saveExpected(draft.value);
                    close();
                  })
                }
              />
              <Button
                title="Cancel"
                action={() => {
                  epoch.current++;
                  setDraft(null);
                }}
              />
              {draft.kind === "order" && draft.id && (
                <Button
                  destructive
                  title="Delete order"
                  disabled={state.loading}
                  action={() =>
                    showDialog(`Delete ${draft.value.name}?`, undefined, [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: () =>
                          void run(async () => {
                            await model.deleteOrder(draft.id!);
                            close();
                          }),
                      },
                    ])
                  }
                />
              )}
              {(draft.kind === "expected" || draft.id) && (
                <>
                  <Button
                    title="History"
                    disabled={state.loading}
                    action={() =>
                      void run(async () => {
                        const generation = epoch.current;
                        const page = await model.history(draft.kind === "order" ? draft.id : null);
                        if (generation === epoch.current) setHistory(page);
                      })
                    }
                  />
                  {history?.items.map((entry) => (
                    <Button
                      key={entry.id}
                      title={`Restore ${new Date(entry.changedAt).toLocaleString()}`}
                      disabled={state.loading}
                      action={() =>
                        showDialog(
                          draft.kind === "order"
                            ? "Restore this episode order for everyone using it?"
                            : "Restore the expected episode list?",
                          undefined,
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Restore",
                              onPress: () =>
                                void run(async () => {
                                  await model.restore(
                                    draft.kind === "order" ? draft.id : null,
                                    entry.id,
                                    draft.value.revision,
                                  );
                                  close();
                                }),
                            },
                          ],
                        )
                      }
                    />
                  ))}
                  {history?.nextCursor && (
                    <Button
                      title="More history"
                      disabled={state.loading}
                      action={() =>
                        void run(async () => {
                          const generation = epoch.current;
                          const page = await model.history(
                            draft.kind === "order" ? draft.id : null,
                            history.nextCursor!,
                          );
                          if (generation === epoch.current)
                            setHistory({ ...page, items: [...history.items, ...page.items] });
                        })
                      }
                    />
                  )}
                </>
              )}
            </View>
          )}
        </>
      }
      renderItem={({ item: entry, index }) =>
        draft ? (
          <View style={styles.item}>
            <Text style={styles.text}>
              {entry.number == null
                ? `Episode ${"absoluteNumber" in entry ? entry.absoluteNumber : ""}`
                : `S${entry.season} E${entry.number}`}
              {entry.title ? ` · ${entry.title}` : ""}
            </Text>
            {"episodeIds" in entry && (
              <Text style={styles.text}>{entry.episodeIds.length} library episodes</Text>
            )}
            {"airDate" in entry && entry.airDate && (
              <Text style={styles.text}>{entry.airDate}</Text>
            )}
            <Button
              title="Edit"
              action={() => {
                setEditing(index);
                setSeason(entry.season?.toString() ?? "");
                setNumber(entry.number?.toString() ?? "");
                setTitle(entry.title ?? "");
                if ("episodeIds" in entry) {
                  setMembers(entry.episodeIds);
                  setSpecial(entry.special);
                } else {
                  setAbsolute(entry.absoluteNumber?.toString() ?? "");
                  setDate(entry.airDate ?? "");
                }
              }}
            />
            <Button
              destructive
              title="Remove"
              action={() => {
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
            />
            {draft.kind === "order" && (
              <View style={styles.row}>
                {([-1, 1] as const).map((direction) => (
                  <Button
                    key={direction}
                    title={direction === -1 ? "Move up" : "Move down"}
                    disabled={
                      index + direction < 0 || index + direction >= draft.value.entries.length
                    }
                    action={() => {
                      const next = [...draft.value.entries];
                      [next[index], next[index + direction]] = [
                        next[index + direction]!,
                        next[index]!,
                      ];
                      setDraft({ ...draft, value: { ...draft.value, entries: next } });
                      clearEntry();
                    }}
                  />
                ))}
              </View>
            )}
          </View>
        ) : null
      }
    />
  );
}
