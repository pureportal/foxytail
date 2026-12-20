import { useEffect, useState } from "react";
import { Keyboard, Linking, Platform, View } from "react-native";
import {
  reset_movie_metadata_links,
  update_movie_metadata_links,
  get_movie_metadata_links,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { movieMetadataLinkUrls, movieMetadataLinksInput } from "@foxytail/features";
import { Button, Field, useStyles } from "../controls";
import { Text } from "../ThemedText";

type Links = components["schemas"]["MovieMetadataLinks"];

export function MovieMetadataLinks({
  api,
  id,
  run,
  onRefresh,
}: {
  api: Api;
  id: string;
  run: (work: () => Promise<void>) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const styles = useStyles();
  const [links, setLinks] = useState<Links | null>(null);
  const [tmdb, setTmdb] = useState("");
  const [imdb, setImdb] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const show = (next: Links) => {
    setLinks(next);
    setTmdb(next.tmdbId ?? "");
    setImdb(next.imdbId ?? "");
  };
  const work = (task: () => Promise<void>) =>
    run(async () => {
      Keyboard.dismiss();
      setBusy(true);
      setSaved(false);
      try {
        await task();
      } finally {
        setBusy(false);
      }
    });
  const load = () =>
    run(async () => {
      setFailed(false);
      try {
        show(await get_movie_metadata_links(api, { id }));
      } catch (error) {
        setFailed(true);
        throw error;
      }
    });
  useEffect(() => {
    void load();
  }, [api, id]);
  if (!links)
    return failed ? (
      <Button title="Retry" action={() => void load()} />
    ) : (
      <Text style={styles.muted}>Loading metadata links…</Text>
    );
  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.section}>
        Metadata providers
      </Text>
      <View style={[styles.row, { gap: 8 }]}>
        {!Platform.isTV &&
          movieMetadataLinkUrls(links).map((link) => (
            <Button
              key={link.label}
              title={link.label}
              action={() => void run(() => Linking.openURL(link.url))}
            />
          ))}
        {!links.manual && <Text style={styles.muted}>Automatic matching</Text>}
      </View>
      <Field
        label="TMDB ID"
        value={tmdb}
        maxLength={10}
        editable={!busy}
        keyboardType="number-pad"
        onChangeText={(value) => {
          setTmdb(value);
          setSaved(false);
        }}
      />
      <Field
        label="IMDb ID"
        value={imdb}
        maxLength={12}
        editable={!busy}
        placeholder="tt0133093"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={(value) => {
          setImdb(value);
          setSaved(false);
        }}
      />
      <View style={[styles.row, { gap: 8 }]}>
        <Button
          title="Save links"
          disabled={busy}
          action={() =>
            void work(async () => {
              const input = movieMetadataLinksInput(tmdb, imdb);
              await update_movie_metadata_links(api, { id }, input);
              show({ ...input, manual: true });
              setSaved(true);
              await onRefresh();
            })
          }
        />
        {links.manual && (
          <Button
            title="Use automatic matching"
            disabled={busy}
            action={() =>
              void work(async () => {
                await reset_movie_metadata_links(api, { id });
                show(await get_movie_metadata_links(api, { id }));
                await onRefresh();
              })
            }
          />
        )}
        {saved && (
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            Saved.
          </Text>
        )}
      </View>
    </View>
  );
}
