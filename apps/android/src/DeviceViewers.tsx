import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { allPages, list_accounts, update_device, type Api } from "@foxytail/sdk";
import type { Device, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Button, Loading, useStyles } from "./controls";
import { ThemedModal } from "./ThemedModal";
import { ErrorNotice } from "./Notices";

type Account = components["schemas"]["Account"];

export function DeviceViewers({
  api,
  device,
  close,
  saved,
}: {
  api: Api;
  device: Device;
  close: () => void;
  saved: () => Promise<void>;
}) {
  const styles = useStyles();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [viewers, setViewers] = useState(device.viewers);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    allPages((query) => list_accounts(api, query)).then(
      (found) => active && setAccounts(found),
      (failure: unknown) => active && setError(message(failure)),
    );
    return () => {
      active = false;
    };
  }, [api]);
  async function save() {
    setSaving(true);
    setError("");
    try {
      await update_device(
        api,
        { id: device.id },
        { name: device.name, access: { mode: "shared", viewers } },
      );
      await saved();
      close();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <ThemedModal
      title={`Viewers on ${device.name}`}
      steady="compact"
      close={close}
      closeDisabled={saving}
    >
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.row, { gap: 8 }]}>
        {accounts?.map((account) => (
          <Button
            key={account.id}
            title={account.name}
            selected={viewers.includes(account.id)}
            disabled={saving}
            action={() =>
              setViewers((current) =>
                current.includes(account.id)
                  ? current.filter((id) => id !== account.id)
                  : [...current, account.id],
              )
            }
          />
        ))}
        {!accounts && error === "" && <Loading label="Loading accounts" />}
      </ScrollView>
      {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
      <View style={styles.row}>
        <Button
          primary
          title="Save"
          busy={saving}
          disabled={!accounts || saving || viewers.length === 0}
          action={() => void save()}
        />
      </View>
    </ThemedModal>
  );
}
