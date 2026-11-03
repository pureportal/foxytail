import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

const xml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

export async function newznabFixture(title: string, nzb: string) {
  const secret = randomUUID();
  let capabilityChecks = 0;
  let searches = 0;
  let grabs = 0;
  let gate: Promise<void> | null = null;
  let release: (() => void) | null = null;
  let retrieval: Promise<void> | null = null;
  let releaseRetrieval: (() => void) | null = null;
  const errors: string[] = [];
  const server = createServer(async (request, response) => {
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
    switch (url.searchParams.get("t")) {
      case "caps":
        capabilityChecks++;
        response.end(
          "<caps><limits max='100' default='50'/><searching><music-search available='yes' supportedParams='album,artist'/></searching><categories><category id='3000' name='Audio'><subcat id='3010' name='MP3'/><subcat id='3040' name='Lossless'/></category></categories></caps>",
        );
        break;
      case "music":
        if (
          url.searchParams.get("album") !== title ||
          url.searchParams.get("cat") !== "3000" ||
          url.searchParams.get("offset") !== "0" ||
          url.searchParams.get("o") !== "xml"
        )
          errors.push("Unexpected search parameters");
        searches += 1;
        if (gate) await gate;
        response.end(
          `<rss xmlns:n="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><n:response offset="0" total="3"/><item><title>${xml(title)}.FLAC-TEST</title><guid>good-release</guid><link>http://169.254.169.254/private?apikey=private-link</link><n:attr name="category" value="3040"/><n:attr name="size" value="100000"/><n:attr name="team" value="TEST"/></item><item><title>${xml(title)}.MP3</title><guid>mp3-release</guid><n:attr name="category" value="3010"/><n:attr name="size" value="100000"/></item><item><title>${xml(title)}.FLAC.Password</title><guid>locked-release</guid><n:attr name="category" value="3040"/><n:attr name="size" value="100000"/><n:attr name="password" value="1"/></item></channel></rss>`,
        );
        break;
      case "get":
        if (url.searchParams.get("id") !== "good-release") {
          errors.push("Unreviewed release retrieved");
          response.writeHead(400).end("<error code='300'/>");
        } else {
          grabs += 1;
          if (retrieval) await retrieval;
          response.end(nzb);
        }
        break;
      default:
        errors.push("Unexpected indexer function");
        response.writeHead(400).end("<error code='202'/>");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    secret,
    capabilityChecks: () => capabilityChecks,
    stats: () => ({ searches, grabs, errors }),
    pauseSearch: () => {
      if (gate) throw new Error("Search already paused");
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    resumeSearch: () => {
      release?.();
      gate = null;
      release = null;
    },
    pauseRetrieval: () => {
      if (retrieval) throw new Error("Retrieval already paused");
      retrieval = new Promise<void>((resolve) => {
        releaseRetrieval = resolve;
      });
    },
    resumeRetrieval: () => {
      releaseRetrieval?.();
      retrieval = null;
      releaseRetrieval = null;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        release?.();
        releaseRetrieval?.();
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
