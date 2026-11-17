import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../ThemedText";
import { textStyles } from "../typography";
import { ReaderPage, type ReaderCommand, type ReaderSelectAction } from "./ReaderPage";
import { readerMargins, readerThemes, type ReaderPreferences } from "./readerPreferences";
import type { ReaderEngine, ReaderLocation } from "./readerEngine";
import { blockAt, chapterOf, locateBlock, locateFraction, type TextBook } from "./textBook";

const band = Platform.isTV ? { top: 56, bottom: 48 } : { top: 40, bottom: 40 };

export function TextPages({
  book,
  locator,
  fraction,
  preferences,
  language,
  active,
  assistant,
  onReady,
  onLocation,
  onMenu,
  onSelect,
}: {
  book: TextBook;
  locator: string | null;
  fraction: number;
  preferences: ReaderPreferences;
  language: string;
  active: boolean;
  assistant: boolean;
  onReady: (engine: ReaderEngine) => void;
  onLocation: (location: ReaderLocation) => void;
  onMenu: (command: ReaderCommand) => void;
  onSelect: (selection: { action: ReaderSelectAction; text: string; context: string }) => void;
}) {
  const initial = useMemo(() => {
    const saved = locator?.match(/^text:(\d+)$/);
    return saved ? locateBlock(book, Number(saved[1])) : locateFraction(book, fraction);
  }, []);
  const [unit, setUnit] = useState(initial.unit);
  const [page, setPage] = useState(0);
  const [anchor, setAnchor] = useState(initial.offset);
  const [starts, setStarts] = useState<number[]>([]);
  const insets = useSafeAreaInsets();
  const frame = { top: band.top + insets.top, bottom: band.bottom + insets.bottom };
  const theme = readerThemes[preferences.theme];
  const current = book.units[unit]!;
  const chapter = book.chapters[chapterOf(book, unit)]!;
  const state = useRef({ unit, page, starts });
  state.current = { unit, page, starts };
  const appearance = useMemo(
    () =>
      JSON.stringify({
        size: preferences.size,
        spacing: preferences.spacing,
        font: preferences.font,
        color: theme.color,
        selection: theme.selection,
        justify: preferences.justify,
        margin: readerMargins[preferences.margins][Platform.isTV ? "tv" : "phone"],
        top: frame.top,
        bottom: frame.bottom,
        maxWidth: Platform.isTV ? 760 : 680,
      }),
    [preferences, theme, frame.top, frame.bottom],
  );
  const move = (target: { unit: number; offset: number }) => {
    if (target.unit === state.current.unit && state.current.starts.length) {
      const index = state.current.starts.findLastIndex((start) => start <= target.offset);
      setPage(Math.max(0, index));
      return;
    }
    setStarts([]);
    setUnit(target.unit);
    setPage(0);
    setAnchor(target.offset);
  };
  const turn = (delta: number) => {
    const { unit, page, starts } = state.current;
    if (!starts.length) return;
    const next = page + delta;
    if (next >= 0 && next < starts.length) setPage(next);
    else if (delta > 0 && unit + 1 < book.units.length) {
      setStarts([]);
      setUnit(unit + 1);
      setPage(0);
      setAnchor(-1);
    } else if (delta < 0 && unit > 0) {
      setStarts([]);
      setUnit(unit - 1);
      setPage(-1);
      setAnchor(-1);
    }
  };
  const engine = useRef<ReaderEngine>({
    turn: () => undefined,
    seek: () => undefined,
    open: () => undefined,
    passage: () => null,
    step: 0.01,
  });
  engine.current.turn = turn;
  engine.current.seek = (value) => move(locateFraction(book, value));
  engine.current.open = (index) => {
    const target = book.chapters[index];
    if (target) move({ unit: target.unit, offset: 0 });
  };
  engine.current.passage = () => {
    const { unit, page, starts } = state.current;
    const target = book.units[unit];
    if (!target || !starts.length) return null;
    const text = target.text.slice(starts[page], starts[page + 1] ?? target.text.length).trim();
    return text ? { text: text.slice(0, 3000), context: text.slice(0, 3000) } : null;
  };
  useEffect(() => {
    onReady(engine.current);
  }, []);
  useEffect(() => {
    if (!starts.length) return;
    const offset = starts[page] ?? 0;
    const atEnd = unit === book.units.length - 1 && page === starts.length - 1;
    const value = atEnd ? 1 : Math.min(1, (current.before + offset) / book.characters);
    onLocation({
      locator: `text:${current.first + blockAt(current, offset)}`,
      fraction: value,
      atEnd,
      chapter: chapter.title,
      chapterIndex: chapterOf(book, unit),
      position: `${page + 1} / ${starts.length}`,
    });
  }, [unit, page, starts]);
  const label = [textStyles.small, { color: theme.muted, fontSize: Platform.isTV ? 13 : 12 }];
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <ReaderPage
        style={{ flex: 1 }}
        content={current.content}
        appearance={appearance}
        language={language}
        page={page}
        anchor={anchor}
        selectable={!Platform.isTV}
        assistant={assistant}
        active={active}
        onPages={(event) => {
          setStarts(event.nativeEvent.starts);
          setPage(event.nativeEvent.page);
          setAnchor(-1);
        }}
        onCommand={(event) => {
          const command = event.nativeEvent.command;
          if (command === "previous") turn(-1);
          else if (command === "next") turn(1);
          else onMenu(command);
        }}
        onSelect={(event) => onSelect(event.nativeEvent)}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: insets.top,
          left: 0,
          right: 0,
          height: band.top,
          justifyContent: "center",
          paddingHorizontal: Platform.isTV ? 48 : 20,
        }}
      >
        <Text numberOfLines={1} style={[label, { textAlign: "center" }]}>
          {chapter.title}
        </Text>
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          bottom: insets.bottom,
          left: 0,
          right: 0,
          height: band.bottom,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: Platform.isTV ? 48 : 20,
        }}
      >
        <Text style={label}>{starts.length ? `${page + 1} / ${starts.length}` : ""}</Text>
        <Text style={label}>
          {starts.length
            ? `${Math.round(((current.before + (starts[page] ?? 0)) / book.characters) * 100)}%`
            : ""}
        </Text>
      </View>
    </View>
  );
}
