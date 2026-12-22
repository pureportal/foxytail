import { createServer } from "node:http";
import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { newsServer } from "./news-server";

export async function automaticDownloadFixture(title: string, source: string) {
  const secret = randomUUID();
  const identity = {
    tmdb: String(randomInt(1_000_000, 2_000_000_000)),
    imdb: `tt${randomInt(1_000_000, 2_000_000_000)}`,
  };
  const news = await newsServer();
  const nzb = news.publish([
    { name: "Automatic Movie.mp4", content: await readFile(source) },
    {
      name: "Automatic Movie.nfo",
      content: Buffer.from(
        `<movie><title>${title}</title><uniqueid type="imdb">${identity.imdb}</uniqueid></movie>`,
      ),
    },
  ]);
  let searches = 0,
    grabs = 0;
  let unconfirmed = false;
  const errors: string[] = [];
  const server = createServer((request, response) => {
    try {
      const url = new URL(request.url!, "http://fixture.invalid");
      if (
        request.method !== "GET" ||
        url.pathname !== "/indexer/api" ||
        url.searchParams.get("apikey") !== secret
      )
        throw Error("Unexpected download fixture request");
      response.setHeader("Content-Type", "application/xml");
      switch (url.searchParams.get("t")) {
        case "caps":
          response.end(
            "<caps><limits max='100' default='50'/><searching><movie-search available='yes' supportedParams='q,imdbid'/></searching><categories><category id='2000' name='Movies'/></categories></caps>",
          );
          return;
        case "movie": {
          if (!url.searchParams.has("imdbid")) {
            if (url.searchParams.get("q") !== title) throw Error("Unexpected movie title");
            response.end(
              "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='0'/></channel></rss>",
            );
            return;
          }
          if (url.searchParams.get("imdbid") !== identity.imdb.slice(2))
            throw Error("Unexpected movie identity");
          searches++;
          const release = (id: string) =>
            unconfirmed
              ? `<item><title>${title}.1080p-TEAM</title><guid>${id}</guid><n:attr name='category' value='2000'/><n:attr name='size' value='100000'/></item>`
              : `<item><title>${title.replaceAll(" ", ".")}.1080p-TEAM</title><guid>${id}</guid><n:attr name='category' value='2000'/><n:attr name='size' value='100000'/><n:attr name='imdbid' value='${identity.imdb}'/></item>`;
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
    downloader: news.settings,
    secret,
    identity,
    setUnconfirmed: (value: boolean) => {
      unconfirmed = value;
    },
    stats: () => ({ searches, grabs, downloads: news.requested.length ? 1 : 0, errors }),
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
      await news.close();
    },
  };
}
