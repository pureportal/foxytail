import { useState } from "react";
import { FlatList } from "react-native";
import { Button } from "./controls";
import { ThemedModal } from "./ThemedModal";

export function Choice<Value extends string>({
  label,
  options,
  value,
  change,
  disabled = false,
}: {
  label: string;
  options: { id: Value; label: string }[];
  value: Value;
  change: (value: Value) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.id === value);
  return (
    <>
      <Button
        title={selected ? `${label}: ${selected.label}` : label}
        disabled={disabled || !options.length}
        action={() => setOpen(true)}
      />
      {open && !disabled && (
        <ThemedModal title={label} close={() => setOpen(false)}>
          <FlatList
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: 4 }}
            data={options}
            keyExtractor={(option) => option.id}
            renderItem={({ item }) => (
              <Button
                title={item.label}
                selected={item.id === value}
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
