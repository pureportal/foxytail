import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, ToastAndroid, View } from "react-native";
import {
  get_naming_settings,
  preview_naming_scheme,
  update_naming_scheme,
  type Api,
} from "@foxytail/sdk";
import type { NamingPreview, NamingScheme, NamingSettings as Settings } from "@foxytail/contracts";
import { message, namingKindLabels, namingProblemText, withNamingToken } from "@foxytail/features";
import { Button, Chip, ChipRow, Field, listEndPadding, Loading, useStyles } from "../controls";
import { usePalette } from "../palette";
import { ErrorNotice } from "../Notices";
import { Text } from "../ThemedText";

type NameField = "folder" | "file";
type Selection = { start: number; end: number };

export function NamingSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [kind, setKind] = useState("movie");
  const [names, setNames] = useState<Record<NameField, string>>({ folder: "", file: "" });
  const [preview, setPreview] = useState<NamingPreview | null>(null);
  const [problem, setProblem] = useState("");

  const [busy, setBusy] = useState(false);
  const focused = useRef<NameField>("file");
  const selections = useRef<Record<NameField, Selection | null>>({ folder: null, file: null });
  const sequence = useRef(0);
  const { folder, file } = names;
  const adopt = useCallback((scheme: NamingScheme | undefined) => {
    if (!scheme) return;
    selections.current = { folder: null, file: null };
    setNames({ folder: scheme.folder, file: scheme.file });
  }, []);
  const load = useCallback(async () => {
    const value = await get_naming_settings(api);
    setSettings(value);
    return value;
  }, [api]);
  useEffect(() => {
    void run(async () => {
      const value = await load();
      adopt(value.schemes.find((scheme) => scheme.kind === "movie"));
    });
  }, [run, load, adopt]);
  useEffect(() => {
    if (!folder || !file) return;
    const attempt = ++sequence.current;
    const timer = setTimeout(() => {
      void preview_naming_scheme(api, { kind }, { folder, file })
        .then((value) => {
          if (attempt !== sequence.current) return;
          setPreview(value);
          setProblem("");
        })
        .catch((error: unknown) => {
          if (attempt === sequence.current) setProblem(message(error));
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [api, kind, folder, file]);
  const scheme = settings?.schemes.find((entry) => entry.kind === kind);
  const dirty = Boolean(scheme) && (scheme!.folder !== folder || scheme!.file !== file);
  const standard =
    Boolean(scheme) && folder === scheme!.standardFolder && file === scheme!.standardFile;
  const issue = preview?.problem;
  const tokens = settings?.tokens.filter((token) => kind !== "movie" || !token.episodic) ?? [];
  const change = (field: NameField, value: string) =>
    setNames((current) => ({ ...current, [field]: value }));
  const insert = (token: string) => {
    const field = focused.current;
    const value = names[field];
    const selection = selections.current[field] ?? { start: value.length, end: value.length };
    const next = withNamingToken(value, selection.start, selection.end, token);
    selections.current[field] = { start: next.cursor, end: next.cursor };
    change(field, next.value);
  };
  const save = () => {
    setBusy(true);
    void run(async () => {
      try {
        await update_naming_scheme(api, { kind }, { folder, file });
        await load();
        ToastAndroid.show("Names saved", ToastAndroid.SHORT);
      } finally {
        setBusy(false);
      }
    });
  };
  const nameField = (field: NameField, label: string) => (
    <Field
      label={label}
      value={names[field]}
      maxLength={500}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      editable={!busy}
      style={issue?.field === field ? { borderColor: palette.danger } : undefined}
      onFocus={() => {
        focused.current = field;
      }}
      onSelectionChange={(event) => {
        selections.current[field] = event.nativeEvent.selection;
      }}
      onChangeText={(value) => change(field, value)}
    />
  );
  if (!settings) return <Loading />;
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <ChipRow>
        {Object.entries(namingKindLabels).map(([value, label]) => (
          <Chip
            key={value}
            title={label}
            selected={kind === value}
            action={() => {
              setKind(value);
              setPreview(null);
              adopt(settings.schemes.find((entry) => entry.kind === value));
            }}
          />
        ))}
      </ChipRow>
      {nameField("folder", "Folder")}
      {nameField("file", "File")}
      <View accessibilityLabel="Insert token" style={[styles.row, { gap: 6 }]}>
        {tokens.map((token) => (
          <Chip key={token.name} title={`{${token.name}}`} action={() => insert(token.name)} />
        ))}
      </View>
      <View>
        <Text
          accessibilityElementsHidden={Boolean(issue)}
          importantForAccessibility={issue ? "no" : "auto"}
          style={[styles.muted, { opacity: issue ? 0 : 1 }]}
        >
          Text inside {"< >"} disappears when a token in it has no value. Use / in the file name to
          add a subfolder.
        </Text>
        {issue && (
          <Text
            accessibilityRole="alert"
            style={[
              styles.muted,
              { position: "absolute", left: 0, right: 0, color: palette.danger },
            ]}
          >
            {namingProblemText[issue.code]?.(issue.detail) ?? issue.code}
          </Text>
        )}
      </View>
      {problem !== "" && <ErrorNotice message={problem} dismiss={() => setProblem("")} />}
      <View style={styles.row}>
        <Button
          title="Save names"
          primary
          disabled={!dirty || Boolean(issue)}
          busy={busy}
          action={save}
        />
        <Button
          title="Use Foxytail default"
          disabled={busy || standard || !scheme}
          action={() => {
            if (!scheme) return;
            selections.current = { folder: null, file: null };
            setNames({ folder: scheme.standardFolder, file: scheme.standardFile });
          }}
        />
      </View>
      {preview && preview.samples.length > 0 && (
        <View accessibilityLabel="Preview" style={[styles.item, { gap: 4 }]}>
          {preview.samples.map((sample) => (
            <Text key={sample.path} style={styles.muted}>
              {sample.path}
            </Text>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
