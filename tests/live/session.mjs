import { config } from "dotenv";
import pg from "pg";
import { createHash, randomBytes, randomUUID } from "node:crypto";

export async function withLiveSession(work) {
  config({ quiet: true });
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  const profile = randomUUID();
  const session = randomUUID();
  const token = randomBytes(32).toString("hex");
  const origin = process.env.LIVE_API_ORIGIN ?? "http://127.0.0.1:43990";
  await db.connect();
  const schema = process.env.MEDIA_DB_SCHEMA ?? "foxytail";
  if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error("Invalid database schema");
  await db.query(`SET search_path TO "${schema}",public`);
  try {
    const accounts = (await db.query("SELECT id FROM accounts WHERE admin AND adult ORDER BY id"))
      .rows;
    if (accounts.length !== 1) throw new Error("Expected one local administrator account");
    await db.query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,$3,true)", [
      profile,
      accounts[0].id,
      `Playback verification ${profile.slice(0, 8)}`,
    ]);
    await db.query(
      "INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,administration,expires_at) VALUES($1,$2,$3,$4,$5,'Playback verification',true,now()+interval '1 hour')",
      [
        session,
        accounts[0].id,
        profile,
        createHash("sha256").update(token).digest("hex"),
        randomBytes(32).toString("hex"),
      ],
    );
    const request = (route, data, method = data === undefined ? "GET" : "POST") =>
      fetch(origin + route, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
    const api = async (...args) => {
      const response = await request(...args);
      if (!response.ok) throw new Error(`${args[0]}: ${response.status} ${await response.text()}`);
      return response.status === 204 ? null : response.json();
    };
    return await work({ db, api, request, token, profile, session, origin });
  } finally {
    await db.query("UPDATE sessions SET revoked=true WHERE id=$1", [session]);
    await db.query("DELETE FROM playback_sessions WHERE session_id=$1", [session]);
    await db.query("DELETE FROM events WHERE profile_id=$1", [profile]);
    await db.query("DELETE FROM music_queues WHERE profile_id=$1", [profile]);
    await db.query("DELETE FROM sessions WHERE id=$1", [session]);
    await db.query("DELETE FROM profiles WHERE id=$1", [profile]);
    await db.end();
  }
}
