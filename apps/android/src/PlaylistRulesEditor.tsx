import { Text } from "./ThemedText";
import { View } from "react-native";
import type { Library, PlaylistCondition, SmartPlaylistRules } from "@foxytail/contracts";
import { playlistCondition, playlistCreditRoles, playlistRuleFields } from "@foxytail/features";
import { Button, Field, useStyles } from "./controls";
import { Choice } from "./Choice";

const buttonEdge = { marginHorizontal: -4 };

export function PlaylistRulesEditor({
  value,
  change,
  libraries,
  librariesLoaded,
  librariesLoading,
  refreshLibraries,
  disabled,
}: {
  value: SmartPlaylistRules;
  change: (value: SmartPlaylistRules) => void;
  libraries: Library[];
  librariesLoaded: boolean;
  librariesLoading: boolean;
  refreshLibraries: () => void;
  disabled: boolean;
}) {
  const styles = useStyles();
  function update(index: number, condition: PlaylistCondition) {
    change({
      ...value,
      conditions: value.conditions.map((current, position) =>
        position === index ? condition : current,
      ),
    });
  }
  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.label}>
        Rules
      </Text>
      <View style={buttonEdge}>
        <Choice
          label="Match"
          options={[
            { id: "all", label: "All rules" },
            { id: "any", label: "Any rule" },
          ]}
          value={value.mode}
          change={(mode) => change({ ...value, mode: mode as SmartPlaylistRules["mode"] })}
          disabled={disabled}
        />
      </View>
      {value.conditions.map((condition, index) => (
        <View style={[styles.item, styles.form]} key={index}>
          <View style={[buttonEdge, { flexDirection: "row", alignItems: "center" }]}>
            <View style={{ flex: 1 }}>
              <Choice
                label={`Rule ${index + 1}`}
                options={playlistRuleFields}
                value={condition.field}
                change={(field) =>
                  update(index, playlistCondition(field as PlaylistCondition["field"]))
                }
                disabled={disabled}
              />
            </View>
            <Button
              destructive
              icon="trash"
              label={`Remove rule ${index + 1}`}
              disabled={disabled || value.conditions.length === 1}
              action={() =>
                change({
                  ...value,
                  conditions: value.conditions.filter((_, position) => position !== index),
                })
              }
            />
          </View>
          {(condition.field === "title" ||
            condition.field === "artist" ||
            condition.field === "album") && (
            <Field
              label="Contains"
              accessibilityLabel={`Rule ${index + 1} contains`}
              value={condition.contains}
              maxLength={200}
              editable={!disabled}
              onChangeText={(contains) => update(index, { ...condition, contains })}
            />
          )}
          {condition.field === "artist" && (
            <View style={buttonEdge}>
              <Choice
                label="Credit role"
                options={playlistCreditRoles}
                value={condition.role ?? ""}
                change={(role) =>
                  update(index, { ...condition, role: (role as typeof condition.role) || null })
                }
                disabled={disabled}
              />
            </View>
          )}
          {condition.field === "library" && (
            <View style={buttonEdge}>
              <Choice
                label="Library"
                options={libraries.map((library) => ({ id: library.id, label: library.name }))}
                value={condition.id}
                change={(id) => update(index, { ...condition, id })}
                disabled={disabled || !librariesLoaded}
              />
            </View>
          )}
          {condition.field === "year" && (
            <View style={{ flexDirection: "row", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="From year"
                  accessibilityLabel={`Rule ${index + 1} from year`}
                  value={condition.from == null ? "" : String(condition.from)}
                  maxLength={4}
                  keyboardType="number-pad"
                  editable={!disabled}
                  onChangeText={(from) =>
                    update(index, { ...condition, from: from === "" ? null : Number(from) })
                  }
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="To year"
                  accessibilityLabel={`Rule ${index + 1} to year`}
                  value={condition.to == null ? "" : String(condition.to)}
                  maxLength={4}
                  keyboardType="number-pad"
                  editable={!disabled}
                  onChangeText={(to) =>
                    update(index, { ...condition, to: to === "" ? null : Number(to) })
                  }
                />
              </View>
            </View>
          )}
        </View>
      ))}
      <View style={buttonEdge}>
        <Button
          icon="plus"
          title="Add rule"
          disabled={disabled || value.conditions.length === 16}
          action={() =>
            change({ ...value, conditions: [...value.conditions, playlistCondition("title")] })
          }
        />
      </View>
      {value.conditions.some((condition) => condition.field === "library") && (
        <View>
          {librariesLoading && !librariesLoaded && (
            <Text style={styles.text}>Loading libraries</Text>
          )}
          {librariesLoaded && libraries.length === 0 && (
            <Text style={styles.text}>No music libraries</Text>
          )}
          {!librariesLoaded && !librariesLoading && (
            <View style={buttonEdge}>
              <Button title="Load libraries" disabled={disabled} action={refreshLibraries} />
            </View>
          )}
        </View>
      )}
    </View>
  );
}
