import assert from "node:assert/strict";
import test from "node:test";
import { Api, type Transport } from "../packages/sdk/src/index.ts";
import { DeviceInvitations } from "../packages/features/src/device-invitations.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
const invitation = {
  id: "00000000-0000-4000-8000-000000000001",
  invitation_uri: `https://media.example/pair#server_id=00000000-0000-4000-8000-000000000002&invitation=${"a".repeat(64)}`,
  expires_at: "2030-01-01T12:00:00Z",
};
const review = { ...invitation, status: "claimed", user_code: "1234ABCD", device_name: "Phone" };
const response = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

test("clearing an invitation owner discards a late link without publishing its QR secret", async () => {
  const result = deferred<Awaited<ReturnType<Transport>>>();
  let requests = 0;
  const model = new DeviceInvitations(
    new Api("https://media.example", null, async () => {
      requests++;
      return result.promise;
    }),
  );
  const pending = model.create();
  await model.create();
  assert.equal(requests, 1);
  model.clear();
  result.resolve(response(invitation));
  await pending;
  assert.deepEqual(model.getSnapshot(), {
    invitation: null,
    review: null,
    busy: false,
    error: null,
  });
});

test("late invitation review cannot reopen an invitation after cancellation", async () => {
  const result = deferred<Awaited<ReturnType<Transport>>>();
  const model = new DeviceInvitations(
    new Api("https://media.example", null, async (_url, options) => {
      if (options?.method === "POST") return response(invitation);
      if (options?.method === "DELETE") return response(null, 204);
      return result.promise;
    }),
  );
  await model.create();
  const pending = model.refresh();
  await model.cancel();
  result.resolve(response(review));
  await pending;
  assert.deepEqual(model.getSnapshot(), {
    invitation: null,
    review: null,
    busy: false,
    error: null,
  });
});

test("failed invitation cancellation retains the link and retries the same server reference", async () => {
  const paths: string[] = [];
  const model = new DeviceInvitations(
    new Api("https://media.example", null, async (url, options) => {
      if (options?.method === "POST") return response(invitation);
      paths.push(url);
      return paths.length === 1
        ? response({ error: "service_unavailable" }, 503)
        : response(null, 204);
    }),
  );
  await model.create();
  await model.cancel();
  assert.equal(model.getSnapshot().invitation, invitation);
  assert.notEqual(model.getSnapshot().error, null);
  assert.equal(model.getSnapshot().busy, false);
  await model.cancel();
  assert.equal(model.getSnapshot().invitation, null);
  assert.deepEqual(
    paths,
    [1, 2].map(() => `https://media.example/api/v1/auth/device/invitations/${invitation.id}`),
  );
});

test("invitation refreshes serialize and a retry clears a transient read failure", async () => {
  const result = deferred<Awaited<ReturnType<Transport>>>();
  let reads = 0;
  const model = new DeviceInvitations(
    new Api("https://media.example", null, async (_url, options) => {
      if (options?.method === "POST") return response(invitation);
      reads++;
      return reads === 1 ? result.promise : response(review);
    }),
  );
  await model.create();
  const pending = model.refresh();
  await model.refresh();
  assert.equal(reads, 1);
  result.resolve(response({ error: "service_unavailable" }, 503));
  await pending;
  assert.notEqual(model.getSnapshot().error, null);
  await model.refresh();
  assert.equal(model.getSnapshot().review?.user_code, "1234ABCD");
  assert.equal(model.getSnapshot().error, null);
});
