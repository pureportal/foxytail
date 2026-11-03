import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { TextInput, View } from "react-native";
import { ProviderRequests } from "@foxytail/features";
import { metadata_search_providers, type Api } from "@foxytail/sdk";
import type { RequestScope, SearchHit, SearchProvider } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";

export function ProviderRequestForm({
  api,
  run,
  created,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  created: () => Promise<void>;
}) {
  const styles = useStyles();
  const model = useMemo(() => new ProviderRequests(api), [api]);
  const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [providers, setProviders] = useState<SearchProvider[] | null>(null);
  const [kind, setKind] = useState("movie");
  const [provider, setProvider] = useState("");
  const [query, setQuery] = useState("");
  const [entity, setEntity] = useState("release-group");
  const [scope, setScope] = useState<RequestScope["type"]>("title");
  const [season, setSeason] = useState("1");
  const [episode, setEpisode] = useState("1");
  const validScope =
    ((scope !== "season" && scope !== "episode") ||
      (/^\d{1,4}$/.test(season) && Number(season) <= 1000)) &&
    ((scope !== "episode" && scope !== "absolute_episode") ||
      (/^\d{1,5}$/.test(episode) && Number(episode) >= 1 && Number(episode) <= 10000));
  const busy = snapshot.searching || snapshot.requesting || snapshot.cancelling;
  useEffect(() => {
    let active = true;
    void run(async () => {
      const result = await metadata_search_providers(api);
      if (active) setProviders(result);
    });
    return () => {
      active = false;
      model.clear();
    };
  }, [api, model, run]);
  function input(page: number) {
    return {
      integration_id: provider,
      query,
      kind,
      locale: Intl.DateTimeFormat().resolvedOptions().locale,
      entity: kind === "music" ? entity : null,
      page,
    };
  }
  async function request(hit: SearchHit) {
    const selected: RequestScope =
      scope === "season"
        ? { type: scope, season: Number(season) }
        : scope === "episode"
          ? { type: scope, season: Number(season), episode: Number(episode) }
          : scope === "absolute_episode"
            ? { type: scope, episode: Number(episode) }
            : { type: "title" };
    const result = await model.request({
      integration_id: provider,
      reference: hit.reference,
      kind: hit.kind,
      scope: selected,
    });
    if (result) await created();
  }
  if (!providers?.length) return null;
  return (
    <View style={styles.form}>
      <Text style={styles.heading}>Find a title</Text>
      <TextInput
        accessibilityLabel="Search"
        style={styles.input}
        value={query}
        onChangeText={(text) => {
          model.clear();
          setQuery(text);
        }}
        maxLength={200}
        editable={!busy}
      />
      <View style={styles.row}>
        {[
          ["movie", "Movie"],
          ["series", "Series"],
          ["anime", "Anime"],
          ["music", "Album"],
        ].map(([value, label]) => (
          <Button
            key={value}
            title={label!}
            selected={kind === value}
            disabled={busy}
            action={() => {
              model.clear();
              setKind(value!);
              setProvider("");
              setScope("title");
            }}
          />
        ))}
      </View>
      <View style={styles.row}>
        {providers
          .filter((provider) => provider.kinds.includes(kind))
          .map((source) => (
            <Button
              key={source.id}
              title={source.name}
              selected={provider === source.id}
              disabled={busy}
              action={() => {
                model.clear();
                setProvider(source.id);
              }}
            />
          ))}
      </View>
      {kind === "music" && (
        <View style={styles.row}>
          {[
            ["release-group", "Any edition"],
            ["release", "Specific edition"],
          ].map(([value, label]) => (
            <Button
              key={value}
              title={label!}
              selected={entity === value}
              disabled={busy}
              action={() => {
                model.clear();
                setEntity(value!);
              }}
            />
          ))}
        </View>
      )}
      <Button
        title="Search titles"
        disabled={busy || !provider || !query.trim()}
        action={() => void run(() => model.search(input(1)))}
      />
      {busy && (
        <Button
          title="Cancel operation"
          action={() =>
            void run(async () => {
              await model.cancel();
              await created();
            })
          }
        />
      )}
      {snapshot.page && (
        <>
          {(kind === "series" || kind === "anime") && (
            <View style={styles.row}>
              {(kind === "series"
                ? [
                    ["title", "Series"],
                    ["season", "Season"],
                    ["episode", "Episode"],
                  ]
                : [
                    ["title", "Title"],
                    ["absolute_episode", "Absolute episode"],
                  ]
              ).map(([value, label]) => (
                <Button
                  key={value}
                  title={label!}
                  selected={scope === value}
                  disabled={busy}
                  action={() => setScope(value as RequestScope["type"])}
                />
              ))}
            </View>
          )}
          {(scope === "season" || scope === "episode") && (
            <TextInput
              accessibilityLabel="Season"
              style={styles.input}
              value={season}
              onChangeText={setSeason}
              inputMode="numeric"
              maxLength={4}
            />
          )}
          {(scope === "episode" || scope === "absolute_episode") && (
            <TextInput
              accessibilityLabel="Episode"
              style={styles.input}
              value={episode}
              onChangeText={setEpisode}
              inputMode="numeric"
              maxLength={5}
            />
          )}
          {snapshot.page.items.map((hit) => (
            <View
              key={`${hit.provider}:${hit.reference.entity}:${hit.reference.id}`}
              style={styles.item}
            >
              <Text style={styles.text}>
                {hit.title}
                {hit.year ? ` (${hit.year})` : ""}
              </Text>
              {hit.artist && <Text style={styles.text}>{hit.artist}</Text>}
              {hit.disambiguation && <Text style={styles.text}>{hit.disambiguation}</Text>}
              <Button
                title="Request title"
                disabled={busy || !validScope}
                action={() => void run(() => request(hit))}
              />
            </View>
          ))}
          {snapshot.page.next_page && (
            <Button
              title="Next titles"
              disabled={busy}
              action={() => void run(() => model.search(input(snapshot.page!.next_page!)))}
            />
          )}
        </>
      )}
    </View>
  );
}
