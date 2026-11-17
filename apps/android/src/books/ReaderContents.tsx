import { FlatList, Platform } from "react-native";
import { Button } from "../controls";
import { ThemedModal } from "../ThemedModal";
import type { TextChapter } from "./textBook";

export function ReaderContents({
  chapters,
  current,
  open,
  close,
}: {
  chapters: TextChapter[];
  current: number | null;
  open: (chapter: number) => void;
  close: () => void;
}) {
  const start = Math.max(0, current ?? 0);
  return (
    <ThemedModal title="Contents" close={close}>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 4 }}
        data={chapters}
        initialNumToRender={start + 12}
        initialScrollIndex={chapters.length > 12 ? Math.max(0, start - 3) : undefined}
        keyExtractor={(_, index) => String(index)}
        renderItem={({ item, index }) => (
          <Button
            title={item.title}
            selected={index === current}
            preferredFocus={index === start}
            action={() => {
              open(index);
              close();
            }}
          />
        )}
      />
    </ThemedModal>
  );
}
