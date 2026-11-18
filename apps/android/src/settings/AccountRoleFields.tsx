import { View } from "react-native";
import {
  accountRoleOptions,
  allowedAge,
  canLowerRating,
  canRaiseRating,
  childAge,
  type AccountRole,
} from "@foxytail/features";
import { Button, Chip, Field, useStyles } from "../controls";
import { Text } from "../ThemedText";

export type AccountRoles = {
  role: AccountRole;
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
        <Text style={styles.label}>Role</Text>
        <View style={[styles.row, { gap: 6 }]}>
          {accountRoleOptions.map(([role, label]) => (
            <Chip
              key={role}
              title={label}
              selected={roles.role === role}
              action={() => change({ ...roles, role })}
            />
          ))}
        </View>
      </View>
      {roles.role === "child" && <ChildFields roles={roles} change={change} />}
    </>
  );
}
