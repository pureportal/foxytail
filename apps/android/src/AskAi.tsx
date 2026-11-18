import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Keyboard, Linking, Pressable, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  RecommendationConversation,
  recommendationCategories,
  recommendationCategory,
  recommendationTarget,
  turnQuestion,
  type RecommendationCategory,
  type RecommendationKind,
  type RecommendedTitle,
  type TitleTarget,
} from "@foxytail/features";
import { AskPick, AskPlaylist } from "./AskPick";
import { Button, Chip, ChipRow, Input, useStyles } from "./controls";
import { DiscoverTitle } from "./DiscoverTitle";
import { FloatingError } from "./FloatingError";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { useDictation, VoiceButton } from "./VoiceButton";

const locale = Intl.DateTimeFormat().resolvedOptions().locale || "en";

function Starter({
  category,
  text,
  disabled,
  action,
}: {
  category: RecommendationCategory;
  text: string;
  disabled: boolean;
  action: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const radius = themeMetrics(theme).radius;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      disabled={disabled}
      onPress={action}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.item,
        {
          flexBasis: "47%",
          flexGrow: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          marginVertical: 0,
          backgroundColor: palette.glass,
        },
        focused && styles.focused,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: radius,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.accentTint,
        }}
      >
        <Icon name={category.icon} size={20} color={palette.accent} />
      </View>
      <Text style={[textStyles.label, { flex: 1 }]}>{text}</Text>
    </Pressable>
  );
}

export function AskAi({
  api,
  identity,
  run,
  openTitle,
  playMovie,
  playSeries,
  playMusic,
  openRequests,
  question: initialQuestion,
  questionAsked,
  voice,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  openTitle: (target: TitleTarget) => void;
  playMovie: (id: string) => Promise<void>;
  playSeries: (id: string) => Promise<void>;
  playMusic: (items: string[], position: number) => Promise<void>;
  openRequests: () => void;
  question?: string | null;
  questionAsked?: () => void;
  voice: boolean;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [question, setQuestion] = useState("");
  const conversation = useMemo(() => new RecommendationConversation(api, locale), [api]);
  const { kind, turns, busy } = useSyncExternalStore(
    conversation.subscribe,
    conversation.getSnapshot,
  );
  const [requesting, setRequesting] = useState<{
    pick: RecommendedTitle;
    integration: string;
  } | null>(null);
  const category = recommendationCategory(kind);
  useEffect(() => {
    if (!initialQuestion) return;
    conversation.ask(initialQuestion);
    questionAsked?.();
  }, [conversation, initialQuestion]);
  const ask = (text: string, kind?: RecommendationKind, spoken = false) => {
    if (!text.trim() || busy) return;
    Keyboard.dismiss();
    setQuestion("");
    conversation.ask(text, kind, spoken);
  };
  const dictation = useDictation(api, (text) => ask(text, undefined, true));
  const listening = dictation.state.phase === "listening";
  const play = (pick: RecommendedTitle) =>
    void run(() =>
      pick.movie
        ? playMovie(pick.movie.id)
        : pick.series
          ? playSeries(pick.series.id)
          : playMusic([pick.track!.id], 0),
    );
  const playTracks = (items: string[], position: number) =>
    void run(() => playMusic(items, position));
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <Text accessibilityRole="header" style={textStyles.title}>
          Ask AI
        </Text>
        {turns.length > 0 && (
          <Button icon="refresh" title="New conversation" action={() => conversation.reset()} />
        )}
      </View>
      <View style={{ zIndex: 2 }}>
        <View style={[styles.row, { gap: 8, flexWrap: "nowrap" }]}>
          <Input
            accessibilityLabel={category.prompt}
            placeholder={
              listening ? "Listening…" : turns.length ? "Ask a follow-up" : category.prompt
            }
            value={question}
            maxLength={500}
            returnKeyType="send"
            onChangeText={(text) => {
              setQuestion(text);
              if (dictation.state.phase === "idle" && dictation.state.error)
                dictation.dictation.cancel();
            }}
            onSubmitEditing={() => ask(question)}
            style={{ flex: 1, borderRadius: 999 }}
          />
          {voice && <VoiceButton {...dictation} disabled={busy} />}
          <Button
            primary
            icon="sparkles"
            title="Ask"
            disabled={busy || !question.trim()}
            action={() => ask(question)}
          />
        </View>
        {dictation.state.phase === "idle" && dictation.state.error && (
          <FloatingError
            message={dictation.state.error}
            dismiss={() => dictation.dictation.cancel()}
            style={{ top: "100%", marginTop: 6 }}
          />
        )}
      </View>
      <ChipRow>
        {recommendationCategories.map((option) => (
          <Chip
            key={option.kind}
            icon={option.icon}
            title={option.label}
            selected={kind === option.kind}
            action={() => conversation.choose(option.kind)}
          />
        ))}
      </ChipRow>
      {turns.length === 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {category.starters.map((starter) => (
            <Starter
              key={`${kind}:${starter}`}
              category={category}
              text={starter}
              disabled={busy}
              action={() => ask(starter)}
            />
          ))}
        </View>
      )}
      {[...turns].reverse().map((turn, index) => {
        const answer = turn.answer;
        const turnCategory = recommendationCategory(turn.kind);
        return (
          <View key={turns.length - index} style={{ gap: 10, opacity: index === 0 ? 1 : 0.85 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                alignSelf: "flex-start",
                gap: 8,
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 18,
                borderBottomLeftRadius: 4,
                borderWidth: 1,
                borderColor: palette.accentBorder,
                backgroundColor: palette.accentTint,
              }}
            >
              <Icon
                name={turn.spoken ? "microphone" : turnCategory.icon}
                size={16}
                color={palette.accent}
              />
              <Text style={textStyles.label}>{turnQuestion(turn)}</Text>
            </View>
            {turn.state === "loading" && (
              <ActivityIndicator
                accessibilityLabel="Thinking"
                size="large"
                color={palette.accent}
              />
            )}
            {turn.state === "failed" && <Text style={styles.error}>{turn.error}</Text>}
            {answer && (
              <>
                {answer.intro !== "" && <Text style={textStyles.body}>{answer.intro}</Text>}
                {turn.kind === "playlist" ? (
                  <AskPlaylist
                    api={api}
                    name={turnQuestion(turn)}
                    answer={answer}
                    run={run}
                    play={playTracks}
                  />
                ) : (
                  answer.picks.map((pick, pickIndex) => {
                    const action = conversation.action(
                      pick,
                      !identity.child && Boolean(answer.integration_id),
                    );
                    const target = recommendationTarget(pick);
                    const request = () =>
                      setRequesting({ pick, integration: answer.integration_id! });
                    return (
                      <AskPick
                        key={`${pickIndex}:${pick.kind}:${pick.title}`}
                        api={api}
                        pick={pick}
                        action={action}
                        onAction={() =>
                          action === "play"
                            ? play(pick)
                            : action === "open"
                              ? openTitle(target!)
                              : request()
                        }
                        onOpen={
                          target ? () => openTitle(target) : action === "request" ? request : null
                        }
                      />
                    );
                  })
                )}
                {answer.sources.length > 0 && (
                  <ChipRow>
                    {answer.sources.map((source, sourceIndex) => (
                      <Chip
                        key={`${sourceIndex}:${source.url}`}
                        title={source.title}
                        action={() => void run(() => Linking.openURL(source.url))}
                      />
                    ))}
                  </ChipRow>
                )}
                {index === 0 && (
                  <ChipRow>
                    {turnCategory.refinements.map((refinement) => (
                      <Chip
                        key={refinement}
                        icon="sparkles"
                        title={refinement}
                        disabled={busy}
                        action={() => ask(refinement, turn.kind)}
                      />
                    ))}
                  </ChipRow>
                )}
              </>
            )}
          </View>
        );
      })}
      {requesting?.pick.discover && (
        <DiscoverTitle
          api={api}
          identity={identity}
          item={requesting.pick.discover}
          integration={requesting.integration}
          kind={requesting.pick.kind === "movie" ? "movie" : "series"}
          run={run}
          close={() => setRequesting(null)}
          requested={() => conversation.markRequested(requesting.pick)}
          openRequests={openRequests}
        />
      )}
    </ScrollView>
  );
}
