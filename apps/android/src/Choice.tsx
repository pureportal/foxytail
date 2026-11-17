import { useState } from "react";
import { FlatList, Platform } from "react-native";
import { Button, Chip, IconButton } from "./controls";
import type { IconName } from "./Icon";
import { ThemedModal } from "./ThemedModal";

export function Choice<Value extends string>({
  label,
  options,
  value,
  change,
  disabled = false,
  icon,
  chip = false,
}: {
  label: string;
  options: { id: Value; label: string }[];
  value: Value;
  change: (value: Value) => void;
  disabled?: boolean;
  icon?: IconName;
  chip?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selectedIndex = options.findIndex((option) => option.id === value);
  const selected = options[selectedIndex];
  const title = selected ? `${label}: ${selected.label}` : label;
  return (
    <>
      {icon ? (
        <IconButton
          icon={icon}
          label={title}
          active={open}
          disabled={disabled || !options.length}
          action={() => setOpen(true)}
        />
      ) : chip ? (
        <Chip
          title={title}
          selected={Boolean(value)}
          disabled={disabled || !options.length}
          action={() => setOpen(true)}
        />
      ) : (
        <Button title={title} disabled={disabled || !options.length} action={() => setOpen(true)} />
      )}
      {open && !disabled && (
        <ThemedModal title={label} close={() => setOpen(false)}>
          <FlatList
            removeClippedSubviews={!Platform.isTV}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: 4 }}
            data={options}
            initialNumToRender={Math.max(10, selectedIndex + 1)}
            keyExtractor={(option) => option.id}
            renderItem={({ item }) => (
              <Button
                title={item.label}
                icon={item.id === value ? "check" : undefined}
                selected={item.id === value}
                preferredFocus={item.id === value}
                action={() => {
                  change(item.id);
                  setOpen(false);
                }}
              />
            )}
          />
        </ThemedModal>
      )}
    </>
  );
}
