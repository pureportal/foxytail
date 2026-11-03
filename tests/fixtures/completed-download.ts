import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

export async function completedDownload(id: string) {
  const secret = randomUUID();
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const fields = new URLSearchParams(Buffer.concat(chunks).toString());
    response.setHeader("Content-Type", "application/json");
    if (fields.get("apikey") !== secret || request.url !== "/api") {
      response.writeHead(403).end(JSON.stringify({ error: "Invalid fixture request" }));
      return;
    }
    switch (fields.get("mode")) {
      case "version":
        response.end(JSON.stringify({ version: "5.1.3" }));
        break;
      case "queue":
        response.end(JSON.stringify({ queue: { slots: [] } }));
        break;
      case "history":
        response.end(
          JSON.stringify({
            history: {
              slots: [
                {
                  nzo_id: id,
                  name: `foxytail-${id}`,
                  status: "Completed",
                  loaded: false,
                  storage: `/downloads/foxytail-${id}`,
                },
              ],
            },
          }),
        );
        break;
      default:
        response.writeHead(400).end(JSON.stringify({ error: "Unsupported fixture operation" }));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing fixture address");
  return {
    url: `http://127.0.0.1:${address.port}`,
    secret,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
