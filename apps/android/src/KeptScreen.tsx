import { Activity, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Platform, TVFocusGuideView, View } from "react-native";

type FocusableView = ComponentRef<typeof View> & { requestTVFocus(): void };

const fill = { flex: 1, minWidth: 0, minHeight: 0 } as const;

export function KeptScreen({ active, children }: { active: boolean; children: ReactNode }) {
  const screen = useRef<FocusableView>(null);
  const covered = useRef(false);
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);
  useEffect(() => {
    if (active && covered.current && Platform.isTV) screen.current?.requestTVFocus();
    covered.current = opened && !active;
  }, [active, opened]);
  if (!opened) return null;
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <View ref={screen} collapsable={false} style={fill}>
        <TVFocusGuideView autoFocus={Platform.isTV} style={fill}>
          {children}
        </TVFocusGuideView>
      </View>
    </Activity>
  );
}
