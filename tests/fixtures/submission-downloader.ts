import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

export async function submissionDownloader() {
  const secret = randomUUID();
  const posts: { acquisition: string; nzo: string }[] = [];
  let closed = false;
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString();
    response.setHeader("Content-Type", "application/json");
    if (request.url !== "/api" || request.method !== "POST") {
      response.writeHead(400).end(JSON.stringify({ status: false }));
      return;
    }
    if (request.headers["content-type"]?.startsWith("multipart/")) {
      const acquisition = body.match(/foxytail-([a-f0-9-]{36})/)?.[1];
      if (!acquisition || !body.includes(secret)) {
        response.writeHead(400).end(JSON.stringify({ status: false }));
        return;
      }
      const nzo = randomUUID();
      posts.push({ acquisition, nzo });
      response.end(JSON.stringify({ status: true, nzo_ids: [nzo] }));
      return;
    }
    const form = new URLSearchParams(body);
    if (form.get("apikey") !== secret) {
      response.writeHead(403).end("{}");
      return;
    }
    const mode = form.get("mode");
    if (mode !== "queue" && mode !== "history") {
      response.writeHead(400).end("{}");
      return;
    }
    const records =
      mode === "queue"
        ? posts.filter((record) =>
            form.has("search")
              ? form.get("search") === `foxytail-${record.acquisition}`
              : !form.has("nzo_ids") || form.get("nzo_ids")!.split(",").includes(record.nzo),
          )
        : [];
    response.end(
      JSON.stringify({
        [mode]: {
          slots: records.map((record) => ({
            nzo_id: record.nzo,
            filename: `foxytail-${record.acquisition}`,
            status: "Queued",
            percentage: "0",
          })),
        },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    secret,
    posts: () => posts.length,
    close: () => {
      if (closed) return Promise.resolve();
      closed = true;
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}
