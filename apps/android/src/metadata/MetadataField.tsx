import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { addListValue, type MetadataField } from "@foxytail/features";
import { Button, Chip, IconButton, Input, useStyles } from "../controls";
import { usePalette } from "../palette";
import { Text } from "../ThemedText";

export type FieldFrameProps = {
  label: string;
  locked: boolean;
  source: string | null;
  canReset: boolean;
  disabled: boolean;
  onLock: (locked: boolean) => void;
  onReset: () => void;
  error?: string;
};

export function FieldFrame({
  label,
  locked,
  source,
  canReset,
  disabled,
  onLock,
  onReset,
  error,
  children,
}: FieldFrameProps & { children: ReactNode }) {
  const styles = useStyles();
  const palette = usePalette();
  return (
    <View style={{ gap: 4 }}>
      <View style={[styles.actions, { flexWrap: "nowrap", gap: 8 }]}>
        <Text style={styles.label}>{label}</Text>
        {error !== undefined ? (
          <Text
            accessibilityRole="alert"
            numberOfLines={1}
            style={[styles.muted, { flexShrink: 1, color: palette.danger }]}
          >
            {error}
          </Text>
        ) : (
          source && (
            <Text numberOfLines={1} style={[styles.muted, { flexShrink: 1 }]}>
              {source}
            </Text>
          )
        )}
        <View style={{ flexDirection: "row", alignItems: "center", marginLeft: "auto" }}>
          {canReset && (
            <Button
              title="Reset"
              label={`Use sources for ${label.toLowerCase()}`}
              disabled={disabled}
              action={onReset}
            />
          )}
          <IconButton
            icon={locked ? "lock" : "unlock"}
            label={`${locked ? "Unlock" : "Lock"} ${label.toLowerCase()}`}
            active={locked}
            disabled={disabled}
            action={() => onLock(!locked)}
          />
        </View>
      </View>
      {children}
    </View>
  );
}

function ListInput({
  label,
  values,
  limit,
  disabled,
  onChange,
}: {
  label: string;
  values: string[];
  limit: number;
  disabled: boolean;
  onChange: (values: string[]) => void;
}) {
  const [text, setText] = useState("");
  const commit = () => {
    if (!text.trim()) return;
    onChange(addListValue(values, text, limit));
    setText("");
  };
  return (
    <View style={{ gap: 6 }}>
      {values.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {values.map((value) => (
            <Chip
              key={value}
              title={value}
              icon="close"
              label={`Remove ${value}`}
              disabled={disabled}
              action={() => onChange(values.filter((entry) => entry !== value))}
            />
          ))}
        </View>
      )}
      <Input
        accessibilityLabel={`Add ${label.toLowerCase()}`}
        style={{ marginVertical: 0 }}
        value={text}
        editable={!disabled && values.length < limit}
        maxLength={120}
        placeholder={values.length ? "" : "Add genre"}
        submitBehavior="submit"
        returnKeyType="done"
        onChangeText={(next) => {
          if (!next.includes(",")) {
            setText(next);
            return;
          }
          let updated = values;
          for (const part of next.split(",")) updated = addListValue(updated, part, limit);
          onChange(updated);
          setText("");
        }}
        onSubmitEditing={commit}
        onBlur={commit}
      />
    </View>
  );
}

export function FieldControl({
  field,
  value,
  disabled,
  frame,
  onChange,
}: {
  field: MetadataField;
  value: string | string[];
  disabled: boolean;
  frame: FieldFrameProps;
  onChange: (value: string | string[]) => void;
}) {
  if (field.input === "list")
    return (
      <FieldFrame {...frame}>
        <ListInput
          label={field.label}
          values={Array.isArray(value) ? value : []}
          limit={field.max}
          disabled={disabled}
          onChange={onChange}
        />
      </FieldFrame>
    );
  const text = Array.isArray(value) ? value.join(", ") : value;
  const number = field.input === "number";
  const multiline = field.input === "textarea";
  return (
    <FieldFrame {...frame}>
      <Input
        accessibilityLabel={field.label}
        style={[{ marginVertical: 0 }, multiline && { minHeight: 140, textAlignVertical: "top" }]}
        value={text}
        editable={!disabled}
        multiline={multiline}
        keyboardType={number ? "number-pad" : "default"}
        maxLength={number ? String(field.max).length : field.max}
        onChangeText={(next) => onChange(number ? next.replace(/\D/g, "") : next)}
      />
    </FieldFrame>
  );
}
