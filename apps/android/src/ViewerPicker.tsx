import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { ErrorNotice } from "./Notices";
import { Text } from "./ThemedText";
import { Button, Loading, useStyles } from "./controls";
import { Icon } from "./Icon";
import { usePalette } from "./palette";
import { ViewerAvatar } from "./ViewerAvatar";
import { textStyles } from "./typography";

type Viewer = components["schemas"]["Viewer"];

const avatarSize = Platform.isTV ? 104 : 80;

function ViewerTile({
  viewer,
  chosen,
  order,
  disabled,
  preferredFocus,
  toggle,
}: {
  viewer: Viewer;
  chosen: boolean;
  order: number | null;
  disabled: boolean;
  preferredFocus: boolean;
  toggle: () => void;
}) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={viewer.name}
      accessibilityState={{ selected: chosen, disabled: Platform.isTV ? undefined : disabled }}
      disabled={!Platform.isTV && disabled}
      hasTVPreferredFocus={Platform.isTV && preferredFocus}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled) toggle();
      }}
      style={({ pressed }) => ({
        width: avatarSize + 32,
        alignItems: "center",
        gap: 10,
        transform: [{ scale: pressed ? 0.97 : focused ? 1.06 : 1 }],
      })}
    >
      <View
        style={{
          padding: 3,
          borderRadius: avatarSize,
          borderWidth: 3,
          borderColor: focused ? palette.text : chosen ? palette.accent : palette.clear,
        }}
      >
        <ViewerAvatar name={viewer.name} avatar={viewer.avatar} size={avatarSize} chosen={chosen} />
        {chosen && (
          <View
            style={{
              position: "absolute",
              right: -2,
              bottom: -2,
              width: 30,
              height: 30,
              borderRadius: 15,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 2,
              borderColor: palette.background,
              backgroundColor: palette.accent,
            }}
          >
            {order === null ? (
              <Icon name="check" size={16} color={palette.onAccent} />
            ) : (
              <Text style={[textStyles.label, { color: palette.onAccent, fontWeight: "700" }]}>
                {order}
              </Text>
            )}
          </View>
        )}
      </View>
      <Text
        numberOfLines={2}
        style={[
          textStyles.label,
          { textAlign: "center", color: focused || chosen ? palette.text : palette.muted },
        ]}
      >
        {viewer.name}
      </Text>
    </Pressable>
  );
}

export function ViewerChoices({
  api,
  initial,
  submitLabel,
  allowEmpty,
  ordered = false,
  onChosen,
}: {
  api: Api;
  initial: string[];
  submitLabel: string;
  allowEmpty: boolean;
  ordered?: boolean;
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
  if (!viewers)
    return error === "" ? (
      <Loading />
    ) : (
      <ErrorNotice message={error} dismiss={() => setError("")} />
    );
  return (
    <>
      <View
        collapsable={false}
        style={[styles.row, { justifyContent: "center", gap: 24, paddingVertical: 8 }]}
      >
        {viewers.map((viewer, index) => {
          const chosen = selected.includes(viewer.id);
          return (
            <ViewerTile
              key={viewer.id}
              viewer={viewer}
              chosen={chosen}
              order={ordered && chosen ? selected.indexOf(viewer.id) + 1 : null}
              disabled={busy}
              preferredFocus={index === 0}
              toggle={() =>
                setSelected((current) =>
                  chosen ? current.filter((id) => id !== viewer.id) : [...current, viewer.id],
                )
              }
            />
          );
        })}
      </View>
      {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
      <View style={{ alignItems: "center" }}>
        <Button
          title={submitLabel}
          primary
          busy={busy}
          disabled={
            busy ||
            (selected.length === initial.length && selected.every((id) => initial.includes(id))) ||
            (!allowEmpty && selected.length === 0)
          }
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
      </View>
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
    <ScrollView contentContainerStyle={{ alignItems: "center", paddingVertical: 24 }}>
      <View style={[styles.form, { width: "100%", maxWidth: Platform.isTV ? 640 : 560 }]}>
        <Text accessibilityRole="header" style={[styles.heading, { textAlign: "center" }]}>
          Who's watching?
        </Text>
        <ViewerChoices
          api={api}
          initial={[]}
          submitLabel="Start"
          allowEmpty={false}
          ordered
          onChosen={onChosen}
        />
      </View>
    </ScrollView>
  );
}
