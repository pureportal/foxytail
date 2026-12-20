import assert from "node:assert/strict";
import { test } from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { UploadQueue, type UploadEntry } from "../packages/features/src/uploads.ts";
import { message } from "../packages/features/src/api-errors.ts";

type Stored = { received: number; state: string };

test("uploads resend lost parts, follow the server offset and report the import", async () => {
  const content = new File([new Uint8Array(20).fill(7)], "Show.S01E02.mkv");
  const stored: Stored = { received: 0, state: "receiving" };
  const upload = () => ({
    id: "upload",
    name: content.name,
    size: content.size,
    received: stored.received,
    state: stored.state,
    errorCode: null,
    itemId: stored.state === "imported" ? "item" : null,
    target: { type: "series", seriesId: "series" },
    createdAt: new Date().toISOString(),
    chunkBytes: 8,
  });
  const json = (value: unknown, status = 200) => ({
    ok: status < 400,
    status,
    json: async () => value,
  });
  const offsets: number[] = [];
  let failed = false;
  let skipped = false;
  const api = new Api("", null, async (url, options) => {
    if (url === "/api/v1/uploads" && options.method === "POST") return json(upload());
    if (url === "/api/v1/uploads/upload") {
      if (stored.received === content.size && stored.state === "queued") stored.state = "imported";
      return json(upload());
    }
    if (url.startsWith("/api/v1/uploads/upload/content")) {
      const offset = Number(new URL(url, "https://server.invalid").searchParams.get("offset"));
      const body = options.body as Blob;
      offsets.push(offset);
      if (!failed && offset === 8) {
        failed = true;
        throw new TypeError("network down");
      }
      if (!skipped && offset === 16) {
        skipped = true;
        stored.received = 18;
        return json({ code: "upload_offset_mismatch" }, 409);
      }
      stored.received = offset + body.size;
      if (stored.received === content.size) stored.state = "queued";
      return json(upload());
    }
    return json({ code: "not_found" }, 404);
  });
  const queue = new UploadQueue(api, null);
  const imported = new Promise<UploadEntry>((resolve) => queue.onImported(resolve));
  await queue.add(content, { type: "series", seriesId: "series" }, "Show");
  const entry = await imported;
  assert.equal(entry.state, "imported");
  assert.equal(entry.itemId, "item");
  assert.deepEqual(offsets, [0, 8, 8, 16, 18]);
  assert.equal(stored.received, content.size);
  queue.stop();
});

test("a resumed upload only accepts the same file", async () => {
  const api = new Api("", null, async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      items: [
        {
          id: "paused",
          name: "Film.mkv",
          size: 10,
          received: 4,
          state: "receiving",
          errorCode: null,
          itemId: null,
          target: { type: "movie", movieId: "movie" },
          createdAt: new Date().toISOString(),
          chunkBytes: 8,
        },
      ],
      nextCursor: null,
    }),
  }));
  const queue = new UploadQueue(api, null);
  await queue.sync();
  assert.equal(queue.getSnapshot()[0]?.state, "paused");
  assert.equal(queue.getSnapshot()[0]?.attached, false);
  assert.equal(queue.attach("paused", new File([new Uint8Array(9)], "Film.mkv")), false);
  assert.equal(queue.attach("paused", new File([new Uint8Array(10)], "Other.mkv")), false);
  queue.stop();
});

test("stored upload error codes read as their messages", () => {
  assert.equal(
    message("library_folder_unavailable"),
    "No library folder is available for this title. Check Settings → Libraries.",
  );
  assert.equal(message("unknown_code"), "Request failed. Try again.");
});
