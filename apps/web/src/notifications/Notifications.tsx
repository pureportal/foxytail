import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity, Notification } from "@foxytail/contracts";
import { NotificationInbox, message, requestAge, unreadNotifications } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { SectionSpinner } from "../Spinner";
import { browserPushSupported, renewBrowserPush } from "./browserPush";
import "./notifications.css";

const icons = {
  ready: "play",
  new_episode: "series",
  approval: "requests",
  sign_in_ending: "sparkles",
} as const;

function Inbox({
  api,
  inbox,
  onOpen,
  onClose,
}: {
  api: Api;
  inbox: NotificationInbox;
  onOpen: (notification: Notification) => void;
  onClose: () => void;
}) {
  const entries = useSyncExternalStore(inbox.subscribe, inbox.getSnapshot);
  const [unread, setUnread] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState("");
  useEffect(() => {
    inbox.open().then(setUnread, (error) => setProblem(message(error)));
  }, [inbox]);
  return (
    <Modal title="Notifications" className="notifications-modal" steady onClose={onClose}>
      {problem && <ErrorNotice message={problem} />}
      {entries === null && !problem && <SectionSpinner label="Loading" />}
      {entries?.length === 0 && <p className="notifications-empty">No notifications</p>}
      {entries && entries.length > 0 && (
        <ul className="notifications-list">
          {entries.map((entry) => (
            <li key={entry.id} data-unread={unread.has(entry.id) || undefined}>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpen(entry);
                }}
              >
                <span className="notification-poster" aria-hidden="true">
                  <Icon name={icons[entry.kind]} />
                  <DiscoverImageView
                    api={api}
                    file={entry.poster}
                    size="w185"
                    className="notification-poster-image"
                  />
                </span>
                <span className="notification-copy">
                  <strong>{entry.title}</strong>
                  <span>{entry.text}</span>
                  <time dateTime={entry.createdAt}>{requestAge(entry.createdAt)}</time>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

export function NotificationsButton({
  api,
  identity,
  onOpen,
  onPath,
}: {
  api: Api;
  identity: Identity;
  onOpen: (notification: Notification) => void;
  onPath: (path: string) => void;
}) {
  const inbox = useMemo(() => new NotificationInbox(api), [api, identity.profileId]);
  const entries = useSyncExternalStore(inbox.subscribe, inbox.getSnapshot);
  const [open, setOpen] = useState(false);
  const count = unreadNotifications(entries);
  const openPath = useRef(onPath);
  openPath.current = onPath;
  useEffect(() => {
    if (!browserPushSupported()) return;
    void renewBrowserPush(api, identity.accountId).catch(() => undefined);
    const opened = ({ data }: MessageEvent<{ type?: string; path?: string }>) => {
      if (data.type === "open" && data.path) openPath.current(data.path);
    };
    navigator.serviceWorker.addEventListener("message", opened);
    return () => navigator.serviceWorker.removeEventListener("message", opened);
  }, [api, identity.accountId, identity.sessionId]);
  return (
    <>
      <button
        type="button"
        className="icon-button notifications-button"
        aria-label={count > 0 ? `Notifications, ${count} new` : "Notifications"}
        onClick={() => setOpen(true)}
      >
        <Icon name="bell" />
        {count > 0 && <span className="notifications-dot" aria-hidden="true" />}
      </button>
      {open && <Inbox api={api} inbox={inbox} onOpen={onOpen} onClose={() => setOpen(false)} />}
    </>
  );
}
