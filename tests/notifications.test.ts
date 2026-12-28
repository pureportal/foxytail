import assert from "node:assert/strict";
import test from "node:test";
import type { Notification } from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";
import {
  NotificationInbox,
  notificationChoicesFor,
  notificationTitle,
  unreadNotifications,
} from "../packages/features/src/notifications.ts";

const entry = (id: string, read: boolean) => ({ id, read }) as Notification;

function inboxApi(entries: Notification[]) {
  const requests: string[] = [];
  const api = new Api("https://media.example", "token", async (input, init) => {
    const { pathname } = new URL(String(input));
    requests.push(`${init?.method ?? "GET"} ${pathname}`);
    return Response.json(
      pathname.endsWith("/read") ? { marked: 1 } : { items: entries, nextCursor: null },
    );
  });
  return { api, requests };
}

test("opening the inbox keeps what was new marked while everything becomes read", async () => {
  const { api, requests } = inboxApi([entry("new", false), entry("old", true)]);
  const inbox = new NotificationInbox(api);
  await inbox.refresh();
  assert.equal(unreadNotifications(inbox.getSnapshot()), 1);
  assert.deepEqual([...(await inbox.open())], ["new"]);
  assert.equal(unreadNotifications(inbox.getSnapshot()), 0);
  assert(requests.includes("POST /api/v1/notifications/read"));
});

test("an inbox without news is not marked as read again", async () => {
  const { api, requests } = inboxApi([entry("old", true)]);
  assert.equal((await new NotificationInbox(api).open()).size, 0);
  assert.deepEqual(requests, ["GET /api/v1/notifications"]);
});

test("the inbox refreshes only while it is shown", async () => {
  const { api, requests } = inboxApi([entry("new", false)]);
  const inbox = new NotificationInbox(api);
  const stop = inbox.subscribe(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));
  stop();
  assert.equal(requests.length, 1);
});

test("a notification opens its movie, its series or the requests", () => {
  const target = (ids: Partial<Notification>) => notificationTitle({ ...ids } as Notification);
  assert.deepEqual(target({ movieId: "m" }), { type: "movie", id: "m" });
  assert.deepEqual(target({ seriesId: "s" }), { type: "series", id: "s" });
  assert.equal(target({ requestId: "r" }), null);
});

test("people only see the choices that can reach them", () => {
  const kinds = (admin: boolean, child: boolean) =>
    notificationChoicesFor({ admin, child }).map(([choice]) => choice);
  assert.deepEqual(kinds(true, false), ["newEpisode", "ready", "approval"]);
  assert.deepEqual(kinds(false, false), ["newEpisode", "ready"]);
  assert.deepEqual(kinds(false, true), ["newEpisode"]);
});
