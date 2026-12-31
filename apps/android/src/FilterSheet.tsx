import { useState, type ReactNode } from "react";
import { Platform, ScrollView, View } from "react-native";
import { filterValues } from "@foxytail/features";
import { ActionRow, Button, Chip, SearchField } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const searchThreshold = 12;
const shownChoices = 40;
const selectionLimit = 10;

export function FiltersButton({
  active,
  disabled = false,
  open,
}: {
  active: number;
  disabled?: boolean;
  open: () => void;
}) {
  return (
    <Chip
      icon="filter"
      title="Filters"
      count={active}
      label={active > 0 ? `Filters, ${active} active` : "Filters"}
      selected={active > 0}
      disabled={disabled}
      action={open}
    />
  );
}

export function FilterSheet({
  active,
  clear,
  close,
  children,
}: {
  active: number;
  clear: () => void;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <ThemedModal title="Filters" steady close={close}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 18 }}>
        {children}
      </ScrollView>
      <ActionRow>
        <Button primary title="Done" action={close} />
        <Button title="Clear all" disabled={active === 0} action={clear} />
      </ActionRow>
    </ThemedModal>
  );
}

function FilterSection({
  label,
  count = 0,
  note = "",
  children,
}: {
  label: string;
  count?: number;
  note?: string;
  children: ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 12 }}>
        <Text accessibilityRole="header" style={[textStyles.label, { color: palette.muted }]}>
          {count > 0 ? `${label} · ${count}` : label}
        </Text>
        <Text
          accessibilityLiveRegion="polite"
          numberOfLines={1}
          style={[textStyles.small, { flex: 1, textAlign: "right", color: palette.muted }]}
        >
          {note}
        </Text>
      </View>
      {children}
    </View>
  );
}

function ChoiceWrap({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{children}</View>;
}

export function SelectFilter<Value extends string>({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: Value;
  options: readonly (readonly [Value, string])[];
  change: (value: Value) => void;
}) {
  const palette = usePalette();
  const [query, setQuery] = useState("");
  const searchable = options.length > searchThreshold;
  const normalized = query.trim().toLowerCase();
  const matches = searchable
    ? options.filter(
        ([option, text], index) =>
          index === 0 || option === value || text.toLowerCase().includes(normalized),
      )
    : options;
  const shown = matches.slice(0, shownChoices);
  const search = searchable && (
    <SearchField
      style={{ maxWidth: 360 }}
      accessibilityLabel={`Search ${label.toLowerCase()}`}
      value={query}
      maxLength={200}
      onChangeText={setQuery}
      returnKeyType="search"
    />
  );
  return (
    <FilterSection label={label}>
      {!Platform.isTV && search}
      <ChoiceWrap>
        {shown.map(([option, text]) => (
          <Chip
            key={option}
            title={text}
            selected={option === value}
            action={() => change(option)}
          />
        ))}
      </ChoiceWrap>
      {Platform.isTV && search}
      {searchable && shown.length <= 1 && (
        <Text style={[textStyles.small, { color: palette.muted }]}>No matches</Text>
      )}
    </FilterSection>
  );
}

export function ToggleFilter({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <ChoiceWrap>
      <Chip
        icon={value ? "check" : undefined}
        title={label}
        selected={value}
        action={() => change(!value)}
      />
    </ChoiceWrap>
  );
}

export function MultiFilter({
  label,
  values,
  options,
  change,
  allowCustom = false,
}: {
  label: string;
  values: readonly string[];
  options: readonly string[];
  change: (values: string[]) => void;
  allowCustom?: boolean;
}) {
  const palette = usePalette();
  const [query, setQuery] = useState("");
  const [initial] = useState(values);
  const normalized = query.trim().toLowerCase();
  const all = [
    ...new Map(
      [...initial, ...options, ...values].map((value) => [value.toLowerCase(), value]),
    ).values(),
  ];
  const selected = new Set(values.map((value) => value.toLowerCase()));
  const full = values.length >= selectionLimit;
  const choices = all
    .filter((value) => value.toLowerCase().includes(normalized))
    .filter((value, index) => index < shownChoices || selected.has(value.toLowerCase()));
  const custom =
    allowCustom &&
    filterValues([query]).length > 0 &&
    !all.some((value) => value.toLowerCase() === normalized);
  const toggle = (value: string) =>
    change(
      selected.has(value.toLowerCase())
        ? values.filter((entry) => entry.toLowerCase() !== value.toLowerCase())
        : filterValues([...values, value]),
    );
  const addCustom = () => {
    if (!custom || full) return;
    toggle(query.trim());
    setQuery("");
  };
  if (!all.length && !allowCustom) return null;
  const search = (allowCustom || all.length > searchThreshold) && (
    <SearchField
      style={{ maxWidth: 360 }}
      accessibilityLabel={`Search ${label.toLowerCase()}`}
      value={query}
      maxLength={200}
      onChangeText={setQuery}
      returnKeyType={custom ? "done" : "search"}
      onSubmitEditing={addCustom}
    />
  );
  return (
    <FilterSection
      label={label}
      count={values.length}
      note={full ? `Up to ${selectionLimit} ${label.toLowerCase()}` : ""}
    >
      {!Platform.isTV && search}
      <ChoiceWrap>
        {choices.map((value) => {
          const on = selected.has(value.toLowerCase());
          return (
            <Chip
              key={value}
              title={value}
              selected={on}
              disabled={full && !on}
              action={() => toggle(value)}
            />
          );
        })}
        {custom && (
          <Chip icon="plus" title={`Add “${query.trim()}”`} disabled={full} action={addCustom} />
        )}
      </ChoiceWrap>
      {Platform.isTV && search}
      {!choices.length && !custom && (
        <Text style={[textStyles.small, { color: palette.muted }]}>No matches</Text>
      )}
    </FilterSection>
  );
}
