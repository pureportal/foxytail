import { View } from "react-native";
import {
  accountTypes,
  allowedAge,
  canLowerRating,
  canRaiseRating,
  childAge,
  type AccountType,
} from "@foxytail/features";
import { Button, Check, Field, useStyles } from "../controls";
import { Text } from "../ThemedText";

export type AccountRoles = {
  type: AccountType;
  admin: boolean;
  birthYear: string;
  ratingOffset: number;
};

export function validBirthYear(value: string) {
  const year = Number(value);
  return /^\d{4}$/.test(value) && year >= 1900 && year <= new Date().getFullYear();
}

function ChildFields({
  roles,
  change,
}: {
  roles: AccountRoles;
  change: (roles: AccountRoles) => void;
}) {
  const styles = useStyles();
  const birthYear = Number(roles.birthYear);
  const offset = roles.ratingOffset;
  return (
    <>
      <Field
        label="Birth year"
        value={roles.birthYear}
        keyboardType="number-pad"
        maxLength={4}
        onChangeText={(value) => change({ ...roles, birthYear: value.replace(/\D/g, "") })}
      />
      {validBirthYear(roles.birthYear) && (
        <View style={{ gap: 6 }}>
          <Text style={styles.label}>Allowed ratings</Text>
          <View style={styles.row}>
            <Button
              title="−"
              label="Lower"
              disabled={!canLowerRating(birthYear, offset)}
              action={() => change({ ...roles, ratingOffset: offset - 1 })}
            />
            <Text style={[styles.label, { minWidth: 48, textAlign: "center" }]}>
              {`${allowedAge(birthYear, offset)}+`}
            </Text>
            <Button
              title="+"
              label="Raise"
              disabled={!canRaiseRating(birthYear, offset)}
              action={() => change({ ...roles, ratingOffset: offset + 1 })}
            />
            {offset !== 0 && (
              <Button
                title={`Match age ${childAge(birthYear)}`}
                action={() => change({ ...roles, ratingOffset: 0 })}
              />
            )}
          </View>
        </View>
      )}
    </>
  );
}

export function AccountRoleFields({
  roles,
  change,
}: {
  roles: AccountRoles;
  change: (roles: AccountRoles) => void;
}) {
  const styles = useStyles();
  return (
    <>
      <View style={{ gap: 6 }}>
        <Text style={styles.label}>Type</Text>
        <View style={styles.row}>
          {accountTypes.map(([type, label]) => (
            <Button
              key={type}
              title={label}
              selected={roles.type === type}
              action={() => change({ ...roles, type })}
            />
          ))}
        </View>
      </View>
      {roles.type === "child" && !roles.admin && <ChildFields roles={roles} change={change} />}
      <Check
        label="Administrator"
        value={roles.admin}
        change={(admin) => change({ ...roles, admin })}
      />
    </>
  );
}
