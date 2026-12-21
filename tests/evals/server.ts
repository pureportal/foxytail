import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const EXECUTABLE = process.platform === "win32" ? "media-server.exe" : "media-server";
const DATABASE_NAME = /^[a-z][a-z0-9_]{0,50}$/;
const SCHEMA = "foxytail";

type Mode = "serve" | "worker";

function connection(database: string): pg.ClientConfig {
  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database,
    options: `-c search_path=${SCHEMA}`,
  };
}

export async function query<Row extends pg.QueryResultRow>(
  database: string,
  text: string,
  values: unknown[] = [],
): Promise<Row[]> {
  const client = new pg.Client(connection(database));
  await client.connect();
  try {
    return (await client.query<Row>(text, values)).rows;
  } finally {
    await client.end();
  }
}

export async function recreateDatabase(name: string, template?: string): Promise<void> {
  for (const database of [name, template ?? name])
    if (!DATABASE_NAME.test(database)) throw new Error(`Invalid database name ${database}`);
  await query("postgres", `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await query("postgres", `CREATE DATABASE ${name}${template ? ` TEMPLATE ${template}` : ""}`);
}

export class FoxytailServer {
  readonly origin: string;
  readonly data: string;
  private readonly port: number;
  private readonly binary: string;
  private children: ChildProcess[] = [];

  constructor(port: number, name: string) {
    this.port = port;
    this.origin = `http://127.0.0.1:${port}`;
    this.data = path.join(ROOT, "data", name);
    this.binary = path.join(this.data, EXECUTABLE);
  }

  async prepare(): Promise<void> {
    await mkdir(path.join(this.data, "web"), { recursive: true });
    await writeFile(
      path.join(this.data, "web", "index.html"),
      "<!doctype html><title>Foxytail</title>",
    );
    await copyFile(
      path.resolve(ROOT, process.env.CARGO_TARGET_DIR ?? "target", "debug", EXECUTABLE),
      this.binary,
    );
  }

  private environment(database: string): NodeJS.ProcessEnv {
    return {
      ...process.env,
      DB_NAME: database,
      MEDIA_DB_SCHEMA: SCHEMA,
      MEDIA_DATA_ROOT: this.data,
      MEDIA_WEB_ROOT: path.join(this.data, "web"),
      MEDIA_PUBLIC_BASE_URL: this.origin,
      MEDIA_LISTEN: `127.0.0.1:${this.port}`,
      MEDIA_ALLOW_LOCAL_HTTP: "true",
      MEDIA_AUTO_MIGRATE: "false",
      MEDIA_PASSWORD_BREACH_CHECK: "false",
    };
  }

  async migrate(database: string): Promise<void> {
    const child = spawn(this.binary, ["migrate"], {
      env: this.environment(database),
      stdio: ["ignore", "ignore", "inherit"],
      windowsHide: true,
    });
    const [code] = await once(child, "exit");
    if (code !== 0) throw new Error(`Migrations exited with ${code}`);
  }

  async start(database: string, modes: Mode[]): Promise<void> {
    if (
      await fetch(`${this.origin}/health/ready`).then(
        () => true,
        () => false,
      )
    )
      throw new Error(`${this.origin} is already in use`);
    for (const mode of modes) {
      const log = createWriteStream(path.join(this.data, `${mode}.log`));
      const child = spawn(this.binary, [mode], {
        env: this.environment(database),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      child.stdout.pipe(log, { end: false });
      child.stderr.pipe(log, { end: false });
      child.on("close", () => log.end());
      this.children.push(child);
    }
    const serve = this.children[0]!;
    for (let attempt = 0; attempt < 240; attempt += 1) {
      if (serve.exitCode !== null) throw new Error(`Foxytail exited with ${serve.exitCode}`);
      const ready = await fetch(`${this.origin}/health/ready`).then(
        (response) => response.ok,
        () => false,
      );
      if (ready) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Foxytail did not start");
  }

  async setupToken(): Promise<string> {
    const log = await readFile(path.join(this.data, "serve.log"), "utf8");
    const token = [...log.matchAll(/#token=([\w-]+)/g)].at(-1)?.[1];
    if (!token) throw new Error("Foxytail logged no setup link");
    return token;
  }

  async stop(): Promise<void> {
    const children = this.children;
    this.children = [];
    await Promise.all(
      children.map(async (child) => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = once(child, "exit");
        child.kill();
        await exited;
      }),
    );
  }
}
