import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { HomeRow } from "@foxytail/contracts";
import {
  homeRowKey,
  homeRowLabel,
  loadHomeRows,
  message,
  movedHomeRow,
  saveHomeRows,
} from "@foxytail/features";
import { Button, Check, IconButton, Loading } from "./controls";
import { ErrorNotice } from "./Notices";
import { ThemedModal } from "./ThemedModal";

export function HomeEditor({
  api,
  close,
  saved,
}: {
  api: Api;
  close: () => void;
  saved: () => void;
}) {
  const [stored, setStored] = useState<HomeRow[] | null>(null);
  const [rows, setRows] = useState<HomeRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let current = true;
    loadHomeRows(api).then(
      (loaded) => {
        if (!current) return;
        setStored(loaded);
        setRows(loaded);
      },
      (error) => current && setProblem(message(error)),
    );
    return () => {
      current = false;
    };
  }, [api]);
  async function save() {
    setBusy(true);
    setProblem("");
    try {
      await saveHomeRows(api, rows);
      saved();
      close();
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    }
  }
  return (
    <ThemedModal title="Edit Home" steady="compact" close={close} closeDisabled={busy}>
      {stored === null && !problem && <Loading />}
      {stored !== null && (
        <>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 4, gap: 4 }}>
            {rows.map((row, index) => {
              const label = homeRowLabel(row);
              return (
                <View
                  key={homeRowKey(row)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <View style={{ flex: 1 }}>
                    <Check
                      label={label}
                      value={!row.hidden}
                      change={(shown) =>
                        setRows(
                          rows.map((entry) => (entry === row ? { ...row, hidden: !shown } : entry)),
                        )
                      }
                    />
                  </View>
                  <IconButton
                    icon="arrowUp"
                    label={`Move ${label} up`}
                    disabled={index === 0}
                    action={() => setRows(movedHomeRow(rows, index, index - 1))}
                  />
                  <IconButton
                    icon="arrowDown"
                    label={`Move ${label} down`}
                    disabled={index === rows.length - 1}
                    action={() => setRows(movedHomeRow(rows, index, index + 1))}
                  />
                </View>
              );
            })}
          </ScrollView>
          <Button
            primary
            title="Save"
            busy={busy}
            disabled={rows === stored}
            action={() => void save()}
          />
        </>
      )}
      {problem !== "" && <ErrorNotice message={problem} dismiss={() => setProblem("")} />}
    </ThemedModal>
  );
}
