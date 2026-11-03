import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import {
  RequestPolicyEditor,
  RequestPolicyProfiles,
  requestPolicyProfileLabel,
} from "@foxytail/features";
import { Button, Check, Field, useStyles } from "./controls";
import { Choice } from "./Choice";

function PolicyEditor({
  api,
  profile,
  protectedRequests,
  run,
}: {
  api: Api;
  profile: string;
  protectedRequests: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const model = useMemo(
    () => new RequestPolicyEditor(api, profile, protectedRequests),
    [api, profile, protectedRequests],
  );
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const busy = state.loading || state.saving;
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [model, run]);
  return (
    <View style={styles.form}>
      {state.loading && (
        <Text accessibilityRole="progressbar" style={styles.text}>
          Loading request policy
        </Text>
      )}
      {state.policy && (
        <>
          <Check
            label="Auto-approve requests"
            value={state.autoApprove}
            change={(value) => model.setAutoApprove(value)}
            disabled={busy}
          />
          <Check
            label="Unlimited"
            value={state.unlimited}
            change={(value) => model.setUnlimited(value)}
            disabled={busy}
          />
          {!state.unlimited && (
            <Field
              label="Requests per 24 hours"
              value={state.limit}
              onChangeText={(value) => model.setLimit(value)}
              keyboardType="number-pad"
              maxLength={5}
              editable={!busy}
            />
          )}
          <Button
            title="Save policy"
            disabled={!state.canSave}
            action={() =>
              void run(async () => {
                await model.save();
              })
            }
          />
        </>
      )}
      <Button
        title="Reload policy"
        disabled={busy}
        action={() => void run(() => model.refresh())}
      />
    </View>
  );
}

export function RequestPolicyAdministration({
  api,
  identity,
  run,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const directory = useMemo(
    () =>
      new RequestPolicyProfiles(api, {
        id: identity.profile_id,
        name: identity.profile_name,
        account_name: identity.username,
      }),
    [api, identity.profile_id, identity.profile_name, identity.username],
  );
  const state = useSyncExternalStore(directory.subscribe, directory.getSnapshot);
  const [privateScope, setPrivateScope] = useState(false);
  const protectedRequests = privateScope && identity.unlocked;
  const selectedProfile = state.selected.id;
  const choices = state.items.some((profile) => profile.id === state.selected.id)
    ? state.items
    : [state.selected, ...state.items];
  useEffect(() => {
    void run(() => directory.refresh());
    return () => directory.clear();
  }, [directory, run]);
  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      {(state.nextCursor || state.hasPrevious || state.query) && (
        <>
          <Field
            label="Profile search"
            value={state.search}
            maxLength={200}
            onChangeText={(value) => directory.setSearch(value)}
            returnKeyType="search"
            onSubmitEditing={() => void run(() => directory.search())}
          />
          <View style={styles.row}>
            <Button
              title="Search profiles"
              disabled={state.loading}
              action={() => void run(() => directory.search())}
            />
            <Button
              title="Previous profiles"
              disabled={state.loading || !state.hasPrevious}
              action={() => void run(() => directory.previous())}
            />
            <Button
              title="Next profiles"
              disabled={state.loading || !state.nextCursor}
              action={() => void run(() => directory.next())}
            />
          </View>
        </>
      )}
      {state.loading && (
        <Text accessibilityRole="progressbar" style={styles.text}>
          Loading request profiles
        </Text>
      )}
      {!state.loading && state.query && !state.items.length && (
        <Text style={styles.text}>No profiles</Text>
      )}
      <Button
        title="Refresh profiles"
        disabled={state.loading}
        action={() => void run(() => directory.refresh())}
      />
      <Choice
        label="Request profile"
        value={selectedProfile}
        disabled={state.loading}
        change={(id) => directory.select(id)}
        options={choices.map((profile) => ({
          id: profile.id,
          label: requestPolicyProfileLabel(profile),
        }))}
      />
      {identity.unlocked && (
        <Check label="Protected requests" value={protectedRequests} change={setPrivateScope} />
      )}
      <PolicyEditor
        key={`${selectedProfile}:${protectedRequests}`}
        api={api}
        profile={selectedProfile}
        protectedRequests={protectedRequests}
        run={run}
      />
    </ScrollView>
  );
}
