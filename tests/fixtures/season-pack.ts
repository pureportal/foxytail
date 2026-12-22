import { createServer } from "node:http";
import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { newsServer } from "./news-server";

export type FixtureRelease = {
  guid: string;
  title: string;
  files: string[];
  sidecars?: Record<string, string>;
};

export async function seasonPackFixture(
  source: string,
  releasesFor: (season: string | null) => FixtureRelease[],
) {
  const secret = randomUUID();
  const identity = { imdb: `tt${randomInt(1_000_000, 2_000_000_000)}` };
  const media = await readFile(source);
  const news = await newsServer();
  const searches: (string | null)[] = [];
  const grabbed: string[] = [];
  const errors: string[] = [];
  const known = new Map<string, FixtureRelease>();
  const server = createServer((request, response) => {
    try {
      const url = new URL(request.url!, "http://fixture.invalid");
      if (request.method !== "GET" || url.pathname !== "/indexer/api")
        throw Error("Unexpected fixture request");
      if (url.searchParams.get("apikey") !== secret) throw Error("Invalid indexer key");
      response.setHeader("Content-Type", "application/xml");
      switch (url.searchParams.get("t")) {
        case "caps":
          response.end(
            "<caps><limits max='100' default='50'/><searching><tv-search available='yes' supportedParams='q,imdbid,season,ep'/></searching><categories><category id='5000' name='TV'/></categories></caps>",
          );
          return;
        case "tvsearch": {
          if (url.searchParams.get("imdbid") !== identity.imdb.slice(2))
            throw Error("Unexpected series identity");
          const season = url.searchParams.get("season");
          searches.push(season);
          const releases = releasesFor(season);
          for (const release of releases) known.set(release.guid, release);
          const rows = releases
            .map(
              (release) =>
                `<item><title>${release.title}</title><guid>${release.guid}</guid><n:attr name='category' value='5000'/><n:attr name='size' value='${release.files.length * 1_000_000_000}'/><n:attr name='imdbid' value='${identity.imdb}'/></item>`,
            )
            .join("");
          response.end(
            `<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='${releases.length}'/>${rows}</channel></rss>`,
          );
          return;
        }
        case "get": {
          const release = known.get(url.searchParams.get("id")!);
          if (!release) throw Error("Unknown release");
          grabbed.push(release.guid);
          response.end(
            news.publish([
              ...release.files.map((name) => ({ name, content: media })),
              ...Object.entries(release.sidecars ?? {}).map(([name, content]) => ({
                name,
                content: Buffer.from(content),
              })),
            ]),
          );
          return;
        }
        default:
          throw Error("Unexpected indexer operation");
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Fixture failed");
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
    searches,
    grabbed,
    errors,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
      await news.close();
    },
  };
}
