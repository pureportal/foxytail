import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Text } from "./ThemedText";
import { Button, useStyles } from "./controls";

type Viewer = components["schemas"]["Viewer"];

export function ViewerChoices({
  api,
  initial,
  submitLabel,
  allowEmpty,
  onChosen,
}: {
  api: Api;
  initial: string[];
  submitLabel: string;
  allowEmpty: boolean;
  onChosen: (identity: Identity) => Promise<void>;
}) {
  const styles = useStyles();
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [selected, setSelected] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.viewers().then(
      (found) => active && setViewers(found),
      (error: unknown) => active && setError(message(error)),
    );
    return () => {
      active = false;
    };
  }, [api]);
  return (
    <>
      <View style={[styles.row, { gap: 8 }]}>
        {viewers?.map((viewer, index) => {
          const chosen = selected.includes(viewer.id);
          return (
            <Button
              key={viewer.id}
              title={viewer.name}
              selected={chosen}
              disabled={busy}
              preferredFocus={index === 0}
              action={() =>
                setSelected((current) =>
                  chosen ? current.filter((id) => id !== viewer.id) : [...current, viewer.id],
                )
              }
            />
          );
        })}
      </View>
      {error !== "" && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <Button
        title={submitLabel}
        primary
        busy={busy}
        disabled={!viewers || busy || (!allowEmpty && selected.length === 0)}
        action={() => {
          setBusy(true);
          setError("");
          api
            .chooseViewers(selected)
            .then(onChosen)
            .catch((error: unknown) => setError(message(error)))
            .finally(() => setBusy(false));
        }}
      />
    </>
  );
}

export function WhoIsWatching({
  api,
  onChosen,
}: {
  api: Api;
  onChosen: (identity: Identity) => Promise<void>;
}) {
  const styles = useStyles();
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Text accessibilityRole="header" style={styles.heading}>
        Who's watching?
      </Text>
      <ViewerChoices
        api={api}
        initial={[]}
        submitLabel="Start"
        allowEmpty={false}
        onChosen={onChosen}
      />
    </ScrollView>
  );
}
