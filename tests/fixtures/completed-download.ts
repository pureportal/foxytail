import type { APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { newsServer } from "./news-server";

export async function completedDownload(
  request: APIRequestContext,
  headers: Record<string, string>,
) {
  const news = await newsServer();
  const configured = await request.put("/api/v1/settings/downloader", {
    headers,
    data: news.settings,
  });
  if (!configured.ok()) {
    await news.close();
    throw new Error(`Downloader setup failed with ${configured.status()}`);
  }
  const id = randomUUID();
  const directory = path.resolve(
    "data",
    process.env.MEDIA_DB_SCHEMA!,
    "downloads",
    `foxytail-${id}`,
  );
  await mkdir(directory, { recursive: true });
  return { id, directory, close: news.close };
}
