import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

type Notice = { id: string; message: string; dismiss: () => void };

const visibleFor = 6_000;
const ShowNotice = createContext<((notice: Notice) => () => void) | null>(null);

export function ErrorNotice({ message, dismiss }: { message: string; dismiss?: () => void }) {
  const show = useContext(ShowNotice);
  const id = useId();
  const dismissed = useRef(dismiss);
  dismissed.current = dismiss;
  useEffect(
    () => show?.({ id, message, dismiss: () => dismissed.current?.() }),
    [show, id, message],
  );
  return null;
}

export function NoticeHost({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const [notices, setNotices] = useState<readonly Notice[]>([]);
  const remove = useCallback(
    (notice: Notice) => setNotices((current) => current.filter((entry) => entry !== notice)),
    [],
  );
  const show = useCallback(
    (notice: Notice) => {
      setNotices((current) => [...current, notice]);
      return () => remove(notice);
    },
    [remove],
  );
  return (
    <ShowNotice value={show}>
      {children}
      {notices.length > 0 && (
        <View
          pointerEvents="box-none"
          style={[
            {
              position: "absolute",
              top: 12,
              left: 12,
              right: 12,
              zIndex: 20,
              elevation: 8,
              gap: 6,
              alignItems: "center",
            },
            style,
          ]}
        >
          {notices.map((notice) => (
            <NoticeCard key={notice.id} notice={notice} remove={remove} />
          ))}
        </View>
      )}
    </ShowNotice>
  );
}

export function AppNotices({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <NoticeHost style={{ top: insets.top + 8 }}>{children}</NoticeHost>;
}

function NoticeCard({ notice, remove }: { notice: Notice; remove: (notice: Notice) => void }) {
  const palette = usePalette();
  const { theme } = useTheme();
  const close = useCallback(() => {
    remove(notice);
    notice.dismiss();
  }, [notice, remove]);
  useEffect(() => {
    const timer = setTimeout(close, visibleFor);
    return () => clearTimeout(timer);
  }, [close]);
  return (
    <Pressable
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      focusable={false}
      onPress={close}
      style={{
        maxWidth: 640,
        width: "100%",
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: themeMetrics(theme).radius,
        borderWidth: 1,
        borderColor: `${palette.danger}66`,
        backgroundColor: palette.raised,
        boxShadow: "0 12px 32px -12px #000000b3",
      }}
    >
      <Text style={[textStyles.small, { color: palette.danger, fontWeight: "600" }]}>
        {notice.message}
      </Text>
    </Pressable>
  );
}
