import { once } from "node:events";
import { createServer } from "node:http";

export async function retryProxy(upstream: URL) {
  const submitted = new Set<string>();
  let retryCount = 0;
  let recoveredId: string | undefined;
  let retryFailure: string | undefined;
  const operations: object[] = [];
  const server = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/api") {
      response.writeHead(404).end();
      return;
    }
    const started = performance.now();
    let mode: string | null = null;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 1048576) throw new Error("SABnzbd request exceeds the test limit");
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const type = request.headers["content-type"] ?? "application/x-www-form-urlencoded";
      mode = type.startsWith("application/x-www-form-urlencoded")
        ? new URLSearchParams(body.toString()).get("mode")
        : null;
      const result = await fetch(upstream, {
        method: "POST",
        headers: { "Content-Type": type },
        body,
        signal: AbortSignal.timeout(20000),
      });
      const bytes = new Uint8Array(await result.arrayBuffer());
      if (bytes.byteLength > 4194304) throw new Error("SABnzbd response exceeds the test limit");
      const data = JSON.parse(Buffer.from(bytes).toString());
      if (operations.length < 128)
        operations.push({
          mode,
          status: result.status,
          elapsedMillis: Math.round(performance.now() - started),
          slots: (data.queue?.slots ?? data.history?.slots ?? []).map(
            (slot: { nzo_id: string; status: string; loaded?: boolean; percentage?: unknown }) => ({
              id: slot.nzo_id,
              status: slot.status,
              loaded: slot.loaded,
              percentageType: typeof slot.percentage,
            }),
          ),
        });
      for (const id of data.nzo_ids ?? []) submitted.add(id);
      if (data.nzo_id) submitted.add(data.nzo_id);
      if (mode === "retry") {
        retryCount += 1;
        if (data.status !== true || typeof data.nzo_id !== "string") {
          retryFailure = `SABnzbd retry response: HTTP ${result.status}, accepted ${data.status === true}, job ID ${typeof data.nzo_id}`;
          throw new Error("The real SABnzbd service rejected the retry");
        }
        recoveredId = data.nzo_id;
        response.writeHead(502).end();
        return;
      }
      response.writeHead(result.status, { "Content-Type": "application/json" }).end(bytes);
    } catch (error) {
      if (operations.length < 128)
        operations.push({
          mode,
          elapsedMillis: Math.round(performance.now() - started),
          error: error instanceof Error ? error.name : "UnknownError",
        });
      response.writeHead(502).end();
    }
  });
  server.requestTimeout = 25000;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("SABnzbd test proxy did not bind");
  return {
    url: `http://127.0.0.1:${address.port}`,
    submitted,
    operations,
    get retryCount() {
      return retryCount;
    },
    get recoveredId() {
      return recoveredId;
    },
    get retryFailure() {
      return retryFailure;
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
