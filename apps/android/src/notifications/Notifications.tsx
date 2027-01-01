import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScrollView } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity, Notification } from "@foxytail/contracts";
import {
  NotificationInbox,
  message,
  requestAge,
  unreadNotifications,
  type NotificationTarget,
} from "@foxytail/features";
import { IconButton, Loading, useStyles } from "../controls";
import { PosterEntry } from "../PosterEntry";
import { ErrorNotice } from "../Notices";
import { Text } from "../ThemedText";
import { ThemedModal } from "../ThemedModal";
import Notifications from "../specs/NativeNotifications";
import { useDeviceEvent } from "../useDeviceEvent";
import { offerSystemNotifications } from "./systemNotifications";

const icons = {
  ready: "play",
  new_episode: "series",
  approval: "requests",
  sign_in_ending: "sparkles",
} as const;

function Inbox({
  api,
  inbox,
  open,
  close,
}: {
  api: Api;
  inbox: NotificationInbox;
  open: (notification: Notification) => void;
  close: () => void;
}) {
  const styles = useStyles();
  const entries = useSyncExternalStore(inbox.subscribe, inbox.getSnapshot);
  const [unread, setUnread] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState("");
  useEffect(() => {
    inbox.open().then(setUnread, (error) => setProblem(message(error)));
  }, [inbox]);
  return (
    <ThemedModal title="Notifications" steady="compact" close={close}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 4 }}>
        {problem !== "" && <ErrorNotice message={problem} />}
        {entries === null && problem === "" && <Loading />}
        {entries?.length === 0 && <Text style={styles.muted}>No notifications</Text>}
        {entries?.map((entry) => (
          <PosterEntry
            key={entry.id}
            api={api}
            poster={entry.poster}
            icon={icons[entry.kind]}
            title={entry.title}
            detail={`${entry.text} · ${requestAge(entry.createdAt)}`}
            marked={unread.has(entry.id)}
            open={() => {
              close();
              open(entry);
            }}
          />
        ))}
      </ScrollView>
    </ThemedModal>
  );
}

export function NotificationsButton({
  api,
  identity,
  server,
  run,
  open,
}: {
  api: Api;
  identity: Identity;
  server: { id: string; origin: string };
  run: (work: () => Promise<void>) => Promise<void>;
  open: (target: NotificationTarget) => void;
}) {
  const inbox = useMemo(() => new NotificationInbox(api), [api, identity.profileId]);
  const entries = useSyncExternalStore(inbox.subscribe, inbox.getSnapshot);
  const [shown, setShown] = useState(false);
  const count = unreadNotifications(entries);
  const openTapped = () =>
    void run(async () => {
      const tapped = await Notifications.takeOpened();
      if (tapped) open(JSON.parse(tapped) as NotificationTarget);
    });
  useDeviceEvent("foxytailNotification", openTapped);
  useEffect(openTapped, []);
  useEffect(() => {
    if (!identity.shared)
      void run(() =>
        Notifications.watch(server.id, server.origin, identity.sessionId, identity.profileId),
      );
  }, [identity.sessionId, identity.profileId, identity.shared, run, server.id, server.origin]);
  return (
    <>
      <IconButton
        icon="bell"
        label={count > 0 ? `Notifications, ${count} new` : "Notifications"}
        count={count}
        action={() => {
          setShown(true);
          void run(async () => {
            await Notifications.clear();
            if (!identity.shared) await offerSystemNotifications();
          });
        }}
      />
      {shown && <Inbox api={api} inbox={inbox} open={open} close={() => setShown(false)} />}
    </>
  );
}
