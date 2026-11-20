import { useRef, type ReactNode } from "react";
import {
  Platform,
  TVFocusGuideView,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";

export const rowAnchorMargin = 12;

export function FocusRow({ anchor, children }: { anchor?: () => void; children: ReactNode }) {
  if (!Platform.isTV) return children;
  return (
    <TVFocusGuideView autoFocus onFocusEnter={anchor}>
      {children}
    </TVFocusGuideView>
  );
}

export type RowAnchor = {
  onLayout: (event: LayoutChangeEvent) => void;
  anchor: () => void;
};

export function useScrollAnchors() {
  const scroll = useRef<ScrollViewInstance>(null);
  const positions = useRef(new Map<string, number>());
  return {
    scroll,
    row(key: string): RowAnchor {
      return {
        onLayout: (event) => positions.current.set(key, event.nativeEvent.layout.y),
        anchor: () => {
          const top = positions.current.get(key);
          if (top === undefined) return;
          scroll.current?.scrollTo({
            y: Math.max(0, top - rowAnchorMargin),
            animated: true,
          });
        },
      };
    },
  };
}
