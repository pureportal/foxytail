import { useEffect, useState } from "react";
import { View } from "react-native";
import type { TitleLanguages } from "@foxytail/contracts";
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
import { useForegroundReturn } from "./useForegroundReturn";

export function RememberedLanguages({
  api,
  title,
  run,
}: {
  api: Api;
  title: { kind: "movie" | "series"; id: string };
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [languages, setLanguages] = useState<TitleLanguages | null>(null);
  const [version, setVersion] = useState(0);
  useForegroundReturn(() => setVersion((value) => value + 1));
  useEffect(() => {
    let active = true;
    void run(async () => {
      const loaded = await (title.kind === "movie"
        ? get_movie_languages(api, { id: title.id })
        : get_series_languages(api, { id: title.id }));
      if (active) setLanguages(loaded);
    });
    return () => {
      active = false;
    };
  }, [api, run, title.kind, title.id, version]);
  const summary = languages && rememberedLanguages(languages);
  if (!summary) return null;
  const forget = () =>
    void run(async () => {
      await (title.kind === "movie"
        ? forget_movie_languages(api, { id: title.id })
        : forget_series_languages(api, { id: title.id }));
      setLanguages(null);
    });
  return (
    <View style={[styles.row, { gap: 8 }]}>
      <Text style={styles.muted}>{summary}</Text>
      <IconButton icon="close" label="Forget language choice" action={forget} />
    </View>
  );
}
