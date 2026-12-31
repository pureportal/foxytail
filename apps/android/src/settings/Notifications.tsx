import { useEffect, useState, type ReactNode } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import {
  delete_push_subscription,
  get_notification_choices,
  update_notification_choices,
  type Api,
} from "@foxytail/sdk";
import type { Identity, NotificationChoices } from "@foxytail/contracts";
import { notificationChoicesFor } from "@foxytail/features";
import { Button, Check, Loading, pageScroll, useStyles } from "../controls";
import { showSystemNotifications } from "../notifications/systemNotifications";
import Notifications from "../specs/NativeNotifications";
import { Text } from "../ThemedText";
import { TitleSection } from "../TitleDetails";
import { useForegroundReturn } from "../useForegroundReturn";

type Run = (work: () => Promise<void>) => Promise<void>;

function Choices({
  api,
  identity,
  run,
  children,
}: {
  api: Api;
  identity: Identity;
  run: Run;
  children: ReactNode;
}) {
  const [choices, setChoices] = useState<NotificationChoices | null>(null);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    let current = true;
    void run(async () => {
      try {
        const loaded = await get_notification_choices(api);
        if (current) setChoices(loaded);
      } finally {
        if (current) setSettled(true);
      }
    });
    return () => {
      current = false;
    };
  }, [api, run]);
  if (!settled) return <Loading />;
  if (!choices) return children;
  const change = (next: NotificationChoices) => {
    setChoices(next);
    void run(async () => {
      try {
        setChoices(await update_notification_choices(api, next));
      } catch (error) {
        setChoices(choices);
        throw error;
      }
    });
  };
  return (
    <>
      <TitleSection title="Notify me about">
        {notificationChoicesFor(identity).map(([choice, label]) => (
          <Check
            key={choice}
            label={label}
            value={choices[choice]}
            change={(value) => change({ ...choices, [choice]: value })}
          />
        ))}
      </TitleSection>
      {children}
    </>
  );
}

function PhoneNotifications({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [blocked, setBlocked] = useState(false);
  const read = () =>
    void run(async () => {
      const allowed = (await Notifications.choice()) === "on";
      setEnabled(allowed);
      if (allowed) setBlocked(false);
    });
  useEffect(read, []);
  useForegroundReturn(read);
  if (enabled === null) return null;
  return (
    <TitleSection title="This phone">
      <Check
        label="Show notifications"
        value={enabled}
        change={(value) =>
          void run(async () => {
            const allowed = await showSystemNotifications(value);
            setEnabled(allowed);
            setBlocked(value && !allowed);
            if (!allowed) await delete_push_subscription(api);
          })
        }
      />
      {blocked && (
        <View style={styles.row}>
          <Text style={styles.muted}>Allow notifications for Foxytail in Android’s settings.</Text>
          <Button title="Open settings" action={() => void run(() => Linking.openSettings())} />
        </View>
      )}
    </TitleSection>
  );
}

export function NotificationSettings({
  api,
  identity,
  run,
}: {
  api: Api;
  identity: Identity;
  run: Run;
}) {
  return (
    <ScrollView {...pageScroll}>
      <Choices api={api} identity={identity} run={run}>
        {!Platform.isTV && !identity.shared && <PhoneNotifications api={api} run={run} />}
      </Choices>
    </ScrollView>
  );
}
