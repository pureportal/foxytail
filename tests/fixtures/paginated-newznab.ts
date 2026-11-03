import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

export async function paginatedNewznabFixture(title: string) {
  const secret = randomUUID();
  const offsets: number[] = [];
  const errors: string[] = [];
  const escaped = title.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const server = createServer((request, response) => {
    const url = new URL(request.url!, "http://fixture.invalid");
    response.setHeader("Content-Type", "application/xml");
    if (
      request.method !== "GET" ||
      url.pathname !== "/api" ||
      url.searchParams.get("apikey") !== secret
    ) {
      errors.push("Unexpected indexer request");
      response.writeHead(400).end("<error code='200'/>");
      return;
    }
    if (url.searchParams.get("t") === "caps") {
      response.end(
        "<caps><limits max='100' default='50'/><searching><music-search available='yes' supportedParams='album'/></searching><categories><category id='3000' name='Audio'/></categories></caps>",
      );
      return;
    }
    const offset = Number(url.searchParams.get("offset"));
    if (
      url.searchParams.get("t") !== "music" ||
      url.searchParams.get("album") !== title ||
      url.searchParams.get("limit") !== "100" ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset > 607
    ) {
      errors.push("Unexpected search parameters");
      response.writeHead(400).end("<error code='200'/>");
      return;
    }
    offsets.push(offset);
    const rows = Array.from({ length: Math.min(100, 607 - offset) }, (_, index) => {
      const number = String(offset + index).padStart(4, "0");
      return `<item><title>${escaped}.FLAC-${number}</title><guid>release-${number}</guid><n:attr name="size" value="100000"/><n:attr name="category" value="3000"/></item>`;
    }).join("");
    response.end(
      `<rss xmlns:n="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><n:response offset="${offset}" total="607"/>${rows}</channel></rss>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    secret,
    stats: () => ({ offsets: [...offsets], errors: [...errors] }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
