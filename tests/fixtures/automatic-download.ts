import { createServer } from "node:http";
import { randomInt, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export async function automaticDownloadFixture(title: string, incoming: string, source: string) {
  const secret = randomUUID();
  const identity = {
    tmdb: String(randomInt(1_000_000, 2_000_000_000)),
    imdb: `tt${randomInt(1_000_000, 2_000_000_000)}`,
  };
  const nzb = await readFile("crates/server/tests/fixtures/valid.nzb", "utf8");
  let searches = 0,
    grabs = 0,
    submissions = 0;
  let unconfirmed = false;
  const slots: {
    nzo_id: string;
    name: string;
    status: string;
    loaded: boolean;
    storage: string;
  }[] = [];
  const errors: string[] = [];
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url!, "http://fixture.invalid");
      if (
        request.method === "GET" &&
        url.pathname === "/indexer/api" &&
        url.searchParams.get("apikey") === secret
      ) {
        response.setHeader("Content-Type", "application/xml");
        switch (url.searchParams.get("t")) {
          case "caps":
            response.end(
              "<caps><limits max='100' default='50'/><searching><movie-search available='yes' supportedParams='q,imdbid'/></searching><categories><category id='2000' name='Movies'/></categories></caps>",
            );
            return;
          case "movie": {
            if (url.searchParams.get("imdbid") !== identity.imdb.slice(2))
              throw Error("Unexpected movie identity");
            searches++;
            const release = (id: string) =>
              unconfirmed
                ? `<item><title>${title}.1080p-TEAM</title><guid>${id}</guid><n:attr name='category' value='2000'/><n:attr name='size' value='100000'/></item>`
                : `<item><title>Automatic.Movie.1080p-TEAM</title><guid>${id}</guid><n:attr name='category' value='2000'/><n:attr name='size' value='100000'/><n:attr name='imdbid' value='${identity.imdb}'/></item>`;
            response.end(
              `<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='${unconfirmed ? 2 : 1}'/>${release("one")}${unconfirmed ? release("two") : ""}</channel></rss>`,
            );
            return;
          }
          case "get":
            if (url.searchParams.get("id") !== "one") throw Error("Unexpected release selection");
            grabs++;
            response.end(nzb);
            return;
          default:
            throw Error("Unexpected indexer operation");
        }
      }
      if (request.method !== "POST" || url.pathname !== "/sab/api")
        throw Error("Unexpected download fixture request");
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks).toString();
      response.setHeader("Content-Type", "application/json");
      if (request.headers["content-type"]?.startsWith("multipart/form-data")) {
        if (!body.includes(secret) || !body.includes(nzb.trim()))
          throw Error("Unexpected NZB submission");
        const marker = body.match(/name="nzbname"\r\n\r\n(foxytail-[a-f0-9-]{36})\r\n/)?.[1];
        if (!marker) throw Error("Missing durable submission marker");
        submissions++;
        const directory = path.join(incoming, marker);
        await mkdir(directory, { recursive: true });
        await copyFile(source, path.join(directory, "Automatic Movie.mp4"));
        await writeFile(
          path.join(directory, "Automatic Movie.nfo"),
          `<movie><title>${title}</title><uniqueid type="imdb">${identity.imdb}</uniqueid></movie>`,
        );
        const id = randomUUID();
        slots.push({
          nzo_id: id,
          name: marker,
          status: "Completed",
          loaded: false,
          storage: `/downloads/${marker}`,
        });
        response.end(JSON.stringify({ status: true, nzo_ids: [id] }));
        return;
      }
      const fields = new URLSearchParams(body);
      if (fields.get("apikey") !== secret) throw Error("Invalid downloader key");
      switch (fields.get("mode")) {
        case "queue":
          response.end(JSON.stringify({ queue: { slots: [] } }));
          return;
        case "history":
          response.end(JSON.stringify({ history: { slots } }));
          return;
        case "version":
          response.end(JSON.stringify({ version: "5.1.3" }));
          return;
        default:
          throw Error("Unexpected downloader operation");
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Download fixture failed");
      response.writeHead(500).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing fixture address");
  return {
    indexer: `http://127.0.0.1:${address.port}/indexer`,
    downloader: `http://127.0.0.1:${address.port}/sab`,
    secret,
    identity,
    setUnconfirmed: (value: boolean) => {
      unconfirmed = value;
    },
    stats: () => ({ searches, grabs, submissions, errors }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
