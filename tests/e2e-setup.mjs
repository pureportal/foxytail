import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function setupToken(log) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const lines = await readFile(log, "utf8").catch(() => "");
    const token = lines
      .split("\n")
      .map((line) => line.match(/"setup_token":"([^"]+)"/)?.[1])
      .findLast(Boolean);
    if (token) return token;
    await delay(250);
  }
  throw new Error("The server did not log a setup token");
}

export default async function setup(config) {
  const origin = config.projects[0].use.baseURL;
  const token = await setupToken(path.resolve("data", process.env.MEDIA_DB_SCHEMA, "serve.log"));
  const response = await fetch(`${origin}/auth/setup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({
      token,
      email: process.env.E2E_ADMIN_EMAIL,
      displayName: "e2e-admin",
      password: process.env.E2E_ADMIN_PASSWORD,
    }),
  });
  if (!response.ok) throw new Error(`Creating the e2e administrator failed (${response.status})`);
}
