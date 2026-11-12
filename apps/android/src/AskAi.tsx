import { useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Linking, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  askRecommendations,
  recommendationKinds,
  recommendationPoster,
  recommendationStarters,
  recommendationTarget,
  recommendationWatched,
  type RecommendationKind,
  type RecommendationTurn,
  type RecommendedTitle,
  type TitleTarget,
} from "@foxytail/features";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { Button, Input, useStyles } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { DiscoverTitle } from "./DiscoverTitle";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const locale = Intl.DateTimeFormat().resolvedOptions().locale || "en";

function Pick({
  api,
  pick,
  requestable,
  requested,
  open,
  play,
  request,
}: {
  api: Api;
  pick: RecommendedTitle;
  requestable: boolean;
  requested: boolean;
  open: (target: TitleTarget) => void;
  play: () => void;
  request: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const target = recommendationTarget(pick);
  const artwork = recommendationPoster(pick);
  const available = Boolean(
    (pick.movie && pick.movie.available_count > 0) ||
    (pick.series && pick.series.available_count > 0),
  );
  return (
    <View style={[styles.item, { flexDirection: "row", gap: 12 }]}>
      <View
        style={{
          width: 72,
          height: 108,
          borderRadius: themeMetrics(theme).radius,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.raised,
        }}
      >
        <Icon name={pick.kind === "movie" ? "movies" : "series"} size={20} color={palette.muted} />
        {artwork ? (
          <ArtworkImage api={api} artwork={artwork} style={artworkFill} />
        ) : (
          <DiscoverImage api={api} file={pick.discover?.poster} size="w342" style={artworkFill} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <Text style={textStyles.label}>
          {pick.title}
          {pick.year ? <Text style={{ color: palette.muted }}> {pick.year}</Text> : null}
        </Text>
        <Text style={[textStyles.small, { color: palette.muted }]}>{pick.reason}</Text>
        <View style={styles.row}>
          {target ? (
            <>
              <Button
                primary
                icon="play"
                title="Play"
                label={`Play ${pick.title}`}
                disabled={!available}
                action={play}
              />
              <Button
                title="Details"
                label={`Details for ${pick.title}`}
                action={() => open(target)}
              />
              {recommendationWatched(pick) && (
                <Icon name="check" size={20} color={palette.accent} />
              )}
            </>
          ) : requested || pick.discover?.request ? (
            <Text style={styles.muted}>Requested</Text>
          ) : requestable && pick.discover ? (
            <Button icon="plus" title="Request" label={`Request ${pick.title}`} action={request} />
          ) : (
            <Text style={styles.muted}>Not in library</Text>
          )}
        </View>
      </View>
    </View>
  );
}

export function AskAi({
  api,
  identity,
  run,
  openTitle,
  playMovie,
  playSeries,
  openRequests,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  openTitle: (target: TitleTarget) => void;
  playMovie: (id: string) => Promise<void>;
  playSeries: (id: string) => Promise<void>;
  openRequests: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [question, setQuestion] = useState("");
  const [kind, setKind] = useState<RecommendationKind>("any");
  const [turns, setTurns] = useState<RecommendationTurn[]>([]);
  const [requested, setRequested] = useState<ReadonlySet<string>>(new Set());
  const [requesting, setRequesting] = useState<{
    pick: RecommendedTitle;
    integration: string;
  } | null>(null);
  const generation = useRef(0);
  const busy = turns.some((turn) => turn.state === "loading");
  const ask = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    Keyboard.dismiss();
    setQuestion("");
    const current = generation.current;
    const earlier = turns;
    setTurns([...earlier, { question: trimmed, kind, state: "loading" }]);
    void askRecommendations(
      api,
      trimmed,
      kind,
      locale,
      earlier,
      () => current === generation.current,
    ).then((result) => {
      if (result)
        setTurns((existing) =>
          existing.map((turn, index) => (index === earlier.length ? result : turn)),
        );
    });
  };
  const play = (pick: RecommendedTitle) =>
    void run(() =>
      pick.movie
        ? playMovie(pick.movie.id)
        : pick.series
          ? playSeries(pick.series.id)
          : Promise.resolve(),
    );
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <Text accessibilityRole="header" style={textStyles.title}>
          Ask AI
        </Text>
        {turns.length > 0 && (
          <Button
            icon="refresh"
            title="New conversation"
            action={() => {
              generation.current++;
              setTurns([]);
            }}
          />
        )}
      </View>
      <View style={[styles.row, { gap: 8, flexWrap: "nowrap" }]}>
        <Input
          accessibilityLabel="What would you like to watch?"
          placeholder={
            turns.length ? "Refine, for example: shorter, funnier" : "What would you like to watch?"
          }
          value={question}
          maxLength={500}
          returnKeyType="send"
          onChangeText={setQuestion}
          onSubmitEditing={() => ask(question)}
          style={{ flex: 1, borderRadius: 999 }}
        />
        <Button
          primary
          icon="sparkles"
          title="Ask"
          disabled={busy || !question.trim()}
          action={() => ask(question)}
        />
      </View>
      <View style={styles.row}>
        {recommendationKinds.map(([value, label]) => (
          <Button
            key={value}
            title={label}
            selected={kind === value}
            action={() => setKind(value)}
          />
        ))}
      </View>
      {turns.length === 0 && (
        <View style={styles.row}>
          {recommendationStarters.map((starter) => (
            <Button key={starter} title={starter} disabled={busy} action={() => ask(starter)} />
          ))}
        </View>
      )}
      {[...turns].reverse().map((turn, index) => (
        <View key={turns.length - index} style={{ gap: 10 }}>
          <Text style={[textStyles.label, { color: palette.accent }]}>{turn.question}</Text>
          {turn.state === "loading" && (
            <ActivityIndicator accessibilityLabel="Thinking" size="large" color={palette.accent} />
          )}
          {turn.state === "failed" && <Text style={styles.error}>{turn.error}</Text>}
          {turn.answer && (
            <>
              {turn.answer.intro !== "" && <Text style={styles.muted}>{turn.answer.intro}</Text>}
              {turn.answer.picks.map((pick) => (
                <Pick
                  key={`${pick.kind}:${pick.title}`}
                  api={api}
                  pick={pick}
                  requestable={!identity.child && Boolean(turn.answer!.integration_id)}
                  requested={Boolean(
                    pick.discover && requested.has(`${pick.discover.entity}:${pick.discover.id}`),
                  )}
                  open={openTitle}
                  play={() => play(pick)}
                  request={() => setRequesting({ pick, integration: turn.answer!.integration_id! })}
                />
              ))}
              {turn.answer.sources.length > 0 && (
                <View style={styles.row}>
                  {turn.answer.sources.map((source) => (
                    <Button
                      key={source.url}
                      title={source.title}
                      action={() => void run(() => Linking.openURL(source.url))}
                    />
                  ))}
                </View>
              )}
            </>
          )}
        </View>
      ))}
      {requesting?.pick.discover && (
        <DiscoverTitle
          api={api}
          identity={identity}
          item={requesting.pick.discover}
          integration={requesting.integration}
          kind={requesting.pick.kind === "movie" ? "movie" : "series"}
          run={run}
          close={() => setRequesting(null)}
          requested={() =>
            setRequested(
              (current) =>
                new Set([
                  ...current,
                  `${requesting.pick.discover!.entity}:${requesting.pick.discover!.id}`,
                ]),
            )
          }
          openRequests={openRequests}
        />
      )}
    </ScrollView>
  );
}
