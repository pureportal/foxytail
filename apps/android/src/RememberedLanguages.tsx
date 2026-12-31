import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { TitleLanguages } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { rememberedLanguages } from "@foxytail/features";
import {
  get_movie_languages,
  forget_movie_languages,
  get_series_languages,
  forget_series_languages,
  type Api,
} from "@foxytail/sdk";
import { IconButton, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useForegroundReturn } from "./useForegroundReturn";

export function RememberedLanguages({
  api,
  title,
  run,
  children,
}: {
  api: Api;
  title: { kind: "movie" | "series"; id: string };
  run: (work: () => Promise<void>) => Promise<void>;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const { gap } = themeMetrics(useTheme().theme);
  const [languages, setLanguages] = useState<TitleLanguages | null>();
  const [version, setVersion] = useState(0);
  useForegroundReturn(() => setVersion((value) => value + 1));
  useEffect(() => {
    let active = true;
    let loaded: TitleLanguages | null = null;
    void run(async () => {
      loaded = await (title.kind === "movie"
        ? get_movie_languages(api, { id: title.id })
        : get_series_languages(api, { id: title.id }));
    }).then(() => active && setLanguages(loaded));
    return () => {
      active = false;
    };
  }, [api, run, title.kind, title.id, version]);
  const summary = languages && rememberedLanguages(languages);
  const forget = () =>
    void run(async () => {
      await (title.kind === "movie"
        ? forget_movie_languages(api, { id: title.id })
        : forget_series_languages(api, { id: title.id }));
      setLanguages(null);
    });
  return (
    <View style={[styles.actions, { gap: 8, marginTop: -gap / 2, marginBottom: -gap }]}>
      {summary && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={styles.muted}>{summary}</Text>
          <IconButton icon="close" label="Forget language choice" action={forget} />
        </View>
      )}
      {languages !== undefined && children}
    </View>
  );
}
