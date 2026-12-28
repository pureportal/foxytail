import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const reachedWithin = 180000;

export async function actAsPhone({ api }, signal) {
  const receivers = async () => (await api("/api/v1/remote-receivers")).items;
  const until = async (expectation, find) => {
    const deadline = Date.now() + reachedWithin;
    let listed = [];
    while (Date.now() < deadline && !signal.aborted) {
      listed = await receivers();
      const found = find(listed);
      if (found) return found;
      await delay(500);
    }
    throw new Error(`The television did not ${expectation}: ${JSON.stringify(listed)}`);
  };
  let previous;
  const { id, playback } = await until("repeat the episode", (listed) => {
    const receiver = listed.find((entry) => entry.playback);
    const current = receiver?.playback;
    const repeated =
      previous?.itemId === current?.itemId && current?.position < previous?.position - 3;
    previous = current;
    return repeated && receiver;
  });
  const order = async (command, expectation, reached) => {
    await api(`/api/v1/remote-receivers/${id}/commands`, "POST", { command });
    await until(expectation, (listed) => {
      const receiver = listed.find((entry) => entry.id === id);
      return receiver && reached(receiver.playback);
    });
  };
  const subtitle = playback.subtitles[0]?.id;
  assert(subtitle, "The television reported no subtitles");
  await order({ type: "pause" }, "pause", (current) => current?.paused);
  await order(
    { type: "seek", position: 6 },
    "move to the chosen position",
    (current) => current && Math.abs(current.position - 6) < 1.5,
  );
  await order({ type: "subtitles", track: subtitle }, "show the subtitles", (current) =>
    current?.subtitles.some((track) => track.id === subtitle && track.selected),
  );
  await order({ type: "resume" }, "resume", (current) => current && !current.paused);
  await order(
    { type: "next" },
    "play the next episode",
    (current) => current && current.itemId !== playback.itemId,
  );
  await order({ type: "stop" }, "stop", (current) => !current);
}

export async function actAsTelevision({ api, database, schema }, signal) {
  const token = randomBytes(32).toString("hex");
  await database.query(
    `INSERT INTO ${schema}.sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,client_id,expires_at,access_expires_at) SELECT gen_random_uuid(),account_id,profile_id,$1,$2,'Living room',true,'foxytail-tv',now()+interval '1 hour',now()+interval '1 hour' FROM ${schema}.sessions ORDER BY device LIMIT 1`,
    [createHash("sha256").update(token).digest("hex"), randomBytes(32).toString("hex")],
  );
  const movie = (await api("/api/v1/items?section=movies")).items.find(
    (item) => item.title === "Synthetic Movie",
  );
  assert(movie, "The test movie was not scanned");
  const file = (
    await database.query(`SELECT id,fingerprint FROM ${schema}.media_files WHERE item_id=$1`, [
      movie.id,
    ])
  ).rows[0];
  const playback = {
    itemId: movie.id,
    title: movie.title,
    source: {
      type: "movie",
      movieId: movie.movieId,
      fileId: file.id,
      expectedFingerprint: file.fingerprint,
      resume: true,
    },
    position: 5,
    duration: 12,
    paused: false,
    volume: 40,
    hasNext: false,
    hasPrevious: false,
    audio: [],
    subtitles: [],
  };
  const commands = [];
  const receive = () =>
    api("/api/v1/remote-receivers", "POST", { name: "Living room" }, token).then(
      (answer) => answer.commands,
    );
  const report = (current) =>
    api("/api/v1/remote-receivers/playback", "PUT", { playback: current }, token);
  let waiting = receive();
  await delay(2000);
  await report(playback);
  while (!signal.aborted) {
    for (const { type } of await waiting) {
      commands.push(type);
      await report(type === "stop" ? null : { ...playback, paused: type === "pause" });
    }
    waiting = receive();
  }
  await waiting;
  assert.deepEqual(commands, ["pause", "stop"]);
}
