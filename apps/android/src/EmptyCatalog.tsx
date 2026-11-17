import type { ReactNode } from "react";
import { View } from "react-native";
import { Button } from "./controls";
import { Text } from "./ThemedText";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export function EmptyCatalog({
  title,
  clear,
  children,
}: {
  title: string;
  clear?: () => void;
  children?: ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={{ alignItems: "center", gap: 10, paddingVertical: 48 }}>
      <Text accessibilityRole="header" style={[textStyles.section, { color: palette.text }]}>
        {title}
      </Text>
      {clear && <Button title="Clear filters" action={clear} />}
      {children}
    </View>
  );
}
