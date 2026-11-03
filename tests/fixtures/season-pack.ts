import { createServer } from "node:http";
import { randomInt, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type FixtureRelease = {
  guid: string;
  title: string;
  season?: number;
  files: string[];
  sidecars?: Record<string, string>;
};

export async function seasonPackFixture(
  incoming: string,
  source: string,
  releasesFor: (season: string | null) => FixtureRelease[],
) {
  const secret = randomUUID();
  const identity = { imdb: `tt${randomInt(1_000_000, 2_000_000_000)}` };
  const nzb = await readFile("crates/server/tests/fixtures/valid.nzb", "utf8");
  const searches: (string | null)[] = [];
  const grabbed: string[] = [];
  const errors: string[] = [];
  const known = new Map<string, FixtureRelease>();
  let pending: FixtureRelease | null = null;
  const slots: {
    nzo_id: string;
    name: string;
    status: string;
    loaded: boolean;
    storage: string;
  }[] = [];
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url!, "http://fixture.invalid");
      if (request.method === "GET" && url.pathname === "/indexer/api") {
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
          case "get":
            pending = known.get(url.searchParams.get("id")!) ?? null;
            if (!pending) throw Error("Unknown release");
            grabbed.push(pending.guid);
            response.end(nzb.replace("Synthetic file", `Synthetic file ${pending.guid}`));
            return;
          default:
            throw Error("Unexpected indexer operation");
        }
      }
      if (request.method !== "POST" || url.pathname !== "/sab/api")
        throw Error("Unexpected fixture request");
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks).toString();
      response.setHeader("Content-Type", "application/json");
      if (request.headers["content-type"]?.startsWith("multipart/form-data")) {
        const marker = body.match(/name="nzbname"\r\n\r\n(foxytail-[a-f0-9-]{36})\r\n/)?.[1];
        if (!marker || !pending) throw Error("Unexpected NZB submission");
        const directory = path.join(incoming, marker);
        for (const file of pending.files) {
          const target = path.join(directory, file);
          await mkdir(path.dirname(target), { recursive: true });
          await copyFile(source, target);
        }
        for (const [file, content] of Object.entries(pending.sidecars ?? {})) {
          await writeFile(path.join(directory, file), content);
        }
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
          response.end(
            JSON.stringify({
              history: {
                slots: slots
                  .filter(
                    (slot) =>
                      !fields.has("nzo_ids") ||
                      fields.get("nzo_ids")!.split(",").includes(slot.nzo_id),
                  )
                  .filter(
                    (slot) => !fields.has("search") || slot.name.includes(fields.get("search")!),
                  ),
              },
            }),
          );
          return;
        case "version":
          response.end(JSON.stringify({ version: "5.1.3" }));
          return;
        default:
          throw Error("Unexpected downloader operation");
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
    downloader: `http://127.0.0.1:${address.port}/sab`,
    secret,
    identity,
    searches,
    grabbed,
    errors,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
