import {
  Activity,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { Platform, TVFocusGuideView, View } from "react-native";
import { LoadRetry } from "./LoadRetry";

type FocusableView = ComponentRef<typeof View> & { requestTVFocus(): void };

const fill = { flex: 1, minWidth: 0, minHeight: 0 } as const;

function focusOnceShown(screen: RefObject<FocusableView | null>) {
  const frame = requestAnimationFrame(() => screen.current?.requestTVFocus());
  return () => cancelAnimationFrame(frame);
}

export function WarmScreen({
  active,
  returned,
  children,
}: {
  active: boolean;
  returned: boolean;
  children: ReactNode;
}) {
  const screen = useRef<FocusableView>(null);
  useEffect(() => {
    if (active && returned && Platform.isTV) return focusOnceShown(screen);
  }, [active, returned]);
  return (
    <View ref={screen} collapsable={false} style={active ? fill : { display: "none" }}>
      <TVFocusGuideView
        autoFocus={Platform.isTV}
        trapFocusRight={Platform.isTV}
        focusable={active}
        style={fill}
      >
        <LoadRetry>{children}</LoadRetry>
      </TVFocusGuideView>
    </View>
  );
}

export function KeptScreen({ active, children }: { active: boolean; children: ReactNode }) {
  const screen = useRef<FocusableView>(null);
  const covered = useRef(false);
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);
  useEffect(() => {
    const uncovered = active && covered.current;
    covered.current = opened && !active;
    if (uncovered && Platform.isTV) return focusOnceShown(screen);
  }, [active, opened]);
  if (!opened) return null;
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <View ref={screen} collapsable={false} style={fill}>
        <TVFocusGuideView autoFocus={Platform.isTV} trapFocusRight={Platform.isTV} style={fill}>
          <LoadRetry>{children}</LoadRetry>
        </TVFocusGuideView>
      </View>
    </Activity>
  );
}
