import assert from "node:assert/strict";
import test from "node:test";
import {
  checkServer,
  savedServers,
  serverConnectionFromQr,
  serverConnection,
  deviceChallenge,
  renameSavedServer,
} from "../packages/sdk/src/index.ts";

const server = {
  origin: "https://media.example",
  server_id: "00000000-0000-4000-8000-000000000001",
  name: "Home",
};

test("renaming changes only the selected saved address without mutating the input", () => {
  const alias = { ...server, origin: "https://lan.example:8443" };
  const another = {
    ...server,
    origin: "https://another.example",
    server_id: "00000000-0000-4000-8000-000000000002",
  };
  const servers = [server, alias, another];
  const result = renameSavedServer(servers, server, "  Living room 🦊  ");
  assert.deepEqual(result, [{ ...server, name: "Living room 🦊" }, alias, another]);
  assert.equal(server.name, "Home");
  assert.equal(result.length, 3);
  assert.equal(renameSavedServer(servers, server, "x".repeat(200))[0]!.name.length, 200);
});

test("renaming rejects invalid names and cannot resurrect or rebind an address", () => {
  for (const name of ["", " ", "\n", "bad\nname", "bad\u007fname", "x".repeat(201)])
    assert.throws(() => renameSavedServer([server], server, name), /Enter a server name/);
  assert.throws(() => renameSavedServer([], server, "New"), /no longer available/);
  assert.throws(
    () =>
      renameSavedServer(
        [server],
        { ...server, server_id: "00000000-0000-4000-8000-000000000002" },
        "New",
      ),
    /no longer available/,
  );
  const local = { ...server, origin: "http://127.0.0.1:18496" };
  assert.throws(() => renameSavedServer([local], local, "Local"));
  assert.equal(renameSavedServer([local], local, "Local", true)[0]!.name, "Local");
});

test("saved servers retain distinct origins for the same installation", () => {
  const entries = [server, { ...server, origin: "https://lan.example:8443" }];
  assert.deepEqual(savedServers(entries), entries);
  assert.notEqual(savedServers(entries)[0], server);
  assert.deepEqual(savedServers([]), []);
});

test("saved server data rejects malformed, duplicated and unbounded records", () => {
  for (const value of [
    null,
    {},
    "servers",
    [null],
    [{ ...server, name: 123 }],
    [{ ...server, name: " " }],
    [{ ...server, name: "Home\n" }],
    [{ ...server, name: "a".repeat(201) }],
    [{ ...server, server_id: "other" }],
    [server, server],
    Array(65).fill(server),
  ])
    assert.throws(() => savedServers(value));
});

test("stored origins must be canonical HTTPS addresses", () => {
  for (const origin of [
    "https://MEDIA.example/",
    "https://user:password@media.example",
    "https://media.example/path",
    "https://media.example?token=value",
    "http://media.example",
    "https://media.example#token",
  ])
    assert.throws(() => savedServers([{ ...server, origin }]));
  assert.throws(() => savedServers([{ ...server, origin: "http://127.0.0.1:18096" }]));
  assert.equal(
    savedServers([{ ...server, origin: "http://127.0.0.1:18096" }], true)[0]!.origin,
    "http://127.0.0.1:18096",
  );
});

test("discovery rejects invalid display names before saving a connection", async () => {
  for (const display_name of [undefined, null, {}, "", "bad\nname", "x".repeat(201)])
    await assert.rejects(
      checkServer(server.origin, async () => ({
        ok: true,
        status: 200,
        json: async () => ({ server_id: server.server_id, api_version: "1", display_name }),
      })),
      /Invalid server response/,
    );
});

test("discovery returns only the validated server descriptor", async () => {
  assert.deepEqual(
    await checkServer(server.origin, async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        server_id: server.server_id,
        api_version: "1",
        display_name: server.name,
        extra: "discarded",
      }),
    })),
    server,
  );
});

test("server QR addresses remain HTTPS origins without authorization data", () => {
  assert.deepEqual(serverConnectionFromQr("https://MEDIA.example:8443/"), {
    origin: "https://media.example:8443",
  });
  assert.deepEqual(serverConnectionFromQr("https://b\u00fccher.example"), {
    origin: "https://xn--bcher-kva.example",
  });
  for (const value of [
    null,
    {},
    123,
    "",
    " ",
    "https://media.example\n",
    "http://127.0.0.1:18496",
    "ftp://media.example",
    "https://user:secret@media.example",
    "https://media.example/activate",
    "https://media.example?token=secret",
    "https://media.example#secret",
    "a".repeat(2049),
  ])
    assert.throws(
      () => serverConnectionFromQr(value),
      /Scan a QR code containing an HTTPS server address/,
    );
});

test("device invitation URLs preserve the verified identity and single-use reference", () => {
  const code = "b".repeat(64);
  const fragment = `server_id=${server.server_id}&invitation=${code}`;
  const value = `https://MEDIA.example:8443/pair#${fragment}`;
  const connection = {
    origin: "https://media.example:8443",
    invitation: { serverId: server.server_id, code },
  };
  assert.deepEqual(serverConnectionFromQr(value), connection);
  assert.deepEqual(serverConnection(value), connection);
  assert.throws(() => serverConnection(`http://127.0.0.1:43994/pair#${fragment}`), /HTTPS/);
  assert.equal(
    serverConnection(`http://127.0.0.1:43994/pair#${fragment}`, true).origin,
    "http://127.0.0.1:43994",
  );
});

test("invitation parser rejects ambiguous, credential-bearing and malformed links", () => {
  const fragment = `server_id=${server.server_id}&invitation=${"c".repeat(64)}`;
  for (const value of [
    `https://media.example/pair?${fragment}`,
    `https://media.example/pair?token=secret#${fragment}`,
    `https://user:secret@media.example/pair#${fragment}`,
    `https://media.example/pair#${fragment}&invitation=${"d".repeat(64)}`,
    `https://media.example/pair#${fragment}&server_id=${server.server_id}`,
    `https://media.example/pair#${fragment}&access_token=secret`,
    `https://media.example/pair#server_id=invalid&invitation=${"d".repeat(64)}`,
    `https://media.example/pair#server_id=${server.server_id}&invitation=short`,
    `https://media.example/pair#server_id=${server.server_id}&invitation=${"D".repeat(64)}`,
    `https://media.example/pair/#${fragment}`,
    `https://media.example/pair#${fragment}\n`,
  ])
    assert.throws(() => serverConnectionFromQr(value), /Scan a QR code/);
});

const authorization = {
  server_id: server.server_id,
  device_code: "a".repeat(64),
  user_code: "BCDF-GHJK",
  verification_uri: "https://public.example/activate",
  expires_in: 600,
  interval: 5,
};

test("device challenges link only the public user code on the configured activation page", () => {
  const parsed = deviceChallenge(
    { ...authorization, extra: "discarded" },
    "foxytail-tv",
    server.server_id,
  );
  assert.equal(parsed.verification_uri_complete, "https://public.example/activate?code=BCDF-GHJK");
  assert(!parsed.verification_uri_complete.includes(authorization.device_code));
  assert(!JSON.stringify(parsed).includes("discarded"));
  assert(Date.parse(parsed.expires_at) > Date.now());
});

test("development pairing accepts only loopback HTTP activation pages", () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    const verification_uri = `http://${host}:43990/activate`;
    const challenge = { ...authorization, verification_uri };
    assert.throws(() => deviceChallenge(challenge, "foxytail-tv", server.server_id));
    assert.equal(
      deviceChallenge(challenge, "foxytail-tv", server.server_id, true).verification_uri_complete,
      `${verification_uri}?code=BCDF-GHJK`,
    );
  }
  for (const verification_uri of [
    "http://public.example/activate",
    "http://192.168.1.2:43990/activate",
    "http://127.0.0.1.example/activate",
    "http://user:secret@localhost:43990/activate",
    "http://localhost:43990/activate?token=secret",
    "http://localhost:43990/activate#secret",
    "http://localhost:43990/elsewhere",
  ]) {
    assert.throws(() =>
      deviceChallenge(
        { ...authorization, verification_uri },
        "foxytail-tv",
        server.server_id,
        true,
      ),
    );
  }
});

test("device challenges reject another installation and malformed authorization fields", () => {
  const changes = [
    { server_id: "00000000-0000-4000-8000-000000000009" },
    { device_code: "short" },
    { device_code: "g".repeat(64) },
    { user_code: "BCDFGHJK" },
    { user_code: "ABCD-EFGH" },
    { user_code: "bcdf-ghjk" },
    { expires_in: 0 },
    { expires_in: 1801 },
    { expires_in: "600" },
    { interval: 0 },
    { interval: 31 },
    { interval: 1.5 },
    { interval: NaN },
    { verification_uri: "http://public.example/activate" },
    { verification_uri: "https://user:secret@public.example/activate" },
    { verification_uri: "https://public.example/elsewhere" },
    { verification_uri: "https://public.example/activate?token=secret" },
    { verification_uri: "https://public.example/activate#secret" },
    { verification_uri: "https://" + "a".repeat(2049) },
  ];
  for (const value of [
    null,
    "response",
    {},
    ...changes.map((change) => ({ ...authorization, ...change })),
  ])
    assert.throws(
      () => deviceChallenge(value, "foxytail-tv", server.server_id),
      /invalid device authorization response/,
    );
});
