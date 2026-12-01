import type { ReleasePolicy } from "@foxytail/contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MediaRequest } from "@foxytail/contracts";
import {
  formatBytes,
  packLabel,
  releaseFacts,
  requestAssistantNote,
  requestProgress,
  scoreLabel,
} from "../packages/features/src/request-progress.ts";
import { downloadActivity, requestTransfer } from "../packages/features/src/acquisition-status.ts";

function request(overrides: Partial<MediaRequest>): MediaRequest {
  return {
    id: "request",
    title: "Title",
    kind: "movie",
    provider: "tmdb:movie",
    external_id: "1",
    protected: false,
    status: "monitoring",
    reason: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    scope: { type: "title" },
    automatic_acquisition: true,
    automatic: false,
    submission_pending: false,
    submission_operation_id: null,
    activity: null,
    download: null,
    poster: null,
    year: null,
    ...overrides,
  };
}

const activity = {
  monitor_error: null,
  last_search_at: null,
  next_search_at: null,
  searching: false,
  target_library: "Movies",
  last_search: null,
  policy: {
    format: "any",
    resolution: 1080,
    fallback_resolution: 720,
    fallback_after_hours: 24,
    language: null,
    preferences: { features: [] },
    upgrade: null,
  } satisfies ReleasePolicy,
} satisfies NonNullable<MediaRequest["activity"]>;

const download = {
  status: "downloading",
  percentage: 42,
  release_title: "Movie.2026.1080p.WEB-DL.x265-GRP",
  release_size: 7_200_000_000,
  score: 900,
  traits: null,
  library: "Movies",
} satisfies NonNullable<MediaRequest["download"]>;

test("walks through every stage of an automatic request", () => {
  assert.equal(
    requestProgress(request({ status: "awaiting_approval" })).label,
    "Waiting for approval",
  );
  assert.equal(requestProgress(request({ activity })).label, "Searching");
  assert.equal(requestProgress(request({ status: "selected" })).step, 1);
  assert.equal(requestProgress(request({ status: "submitted" })).label, "Waiting in line");
  const downloading = requestProgress(request({ status: "downloading", download }));
  assert.equal(downloading.label, "Downloading");
  assert.equal(downloading.percentage, 42);
  assert.equal(
    requestProgress(
      request({ status: "downloading", reason: "download_post_processing", download }),
    ).label,
    "Unpacking",
  );
  assert.equal(requestProgress(request({ status: "validating", download })).step, 2);
  assert.equal(
    requestProgress(request({ status: "importing", download })).label,
    "Moving to Movies",
  );
  assert.equal(requestProgress(request({ status: "available", download })).label, "Ready to watch");
  assert.equal(
    requestProgress(request({ status: "available", kind: "manga", download })).label,
    "Ready to read",
  );
  assert.equal(
    requestProgress(request({ status: "available", kind: "music", download })).label,
    "Ready to listen",
  );
});

test("waiting downloads never look further along than running ones", () => {
  const queued = { ...download, status: "queued", percentage: 0 };
  const behind = requestProgress(
    request({ status: "submitted", download: { ...queued, ahead: 3 } }),
  );
  assert.equal(behind.label, "Waiting in line");
  assert.equal(behind.detail, "3 downloads ahead");
  assert.equal(behind.tone, "queued");
  assert.equal(
    requestProgress(request({ status: "submitted", download: { ...queued, ahead: 0 } })).label,
    "Up next",
  );
  const interrupted = requestProgress(
    request({ status: "downloading", download: { ...queued, waiting: "disk_space" } }),
  );
  assert.equal(interrupted.label, "Waiting for disk space");
  assert.equal(interrupted.tone, "blocked");
  assert.equal(interrupted.percentage, null);
  assert.equal(
    requestProgress(
      request({ status: "downloading", download: { ...queued, waiting: "connection" } }),
    ).label,
    "Reconnecting",
  );
  const unpacking = requestProgress(
    request({ status: "downloading", reason: "download_post_processing", download }),
  );
  assert.equal(unpacking.tone, "working");
  assert.equal(unpacking.percentage, null);
});

test("summarises what is downloading and what waits", () => {
  const running = request({
    id: "running",
    status: "downloading",
    download: { ...download, downloaded: 3_000_000_000, size: 7_200_000_000, speed: 12_000_000 },
  });
  const waiting = request({
    id: "waiting",
    status: "submitted",
    download: { ...download, status: "queued", ahead: 1 },
  });
  const full = request({
    id: "full",
    status: "downloading",
    download: { ...download, status: "queued", waiting: "disk_space" },
  });
  const activity = downloadActivity([running, waiting, request({ status: "available" })]);
  assert.deepEqual(
    activity.current.map(({ request }) => request.id),
    ["running"],
  );
  assert.equal(activity.queued, 1);
  assert.equal(activity.blocked, null);
  assert.deepEqual(downloadActivity([running, waiting, full]).blocked, {
    label: "Waiting for disk space",
    count: 1,
  });
  assert.deepEqual(requestTransfer(running.download), [
    "3.0 GB of 7.2 GB",
    "12.0 MB/s",
    "6 min left",
  ]);
});

test("shows a pending search instead of the previous result", () => {
  const previous = {
    ...activity,
    last_search_at: "2026-11-01T00:00:00Z",
    next_search_at: "2026-11-01T00:00:00Z",
    last_search: { found: 1, usable: 0, rejected: 1, reason: "language_mismatch" },
    searching: true,
  };
  const resumed = requestProgress(request({ activity: previous }));
  assert.equal(resumed.label, "Searching");
  assert.equal(resumed.detail, null);
  assert.equal(
    requestProgress(request({ reason: "download_retry", activity: previous })).label,
    "Trying another release",
  );
});

test("explains why nothing is downloading yet", () => {
  const waiting = requestProgress(
    request({
      activity: {
        ...activity,
        last_search_at: "2026-11-01T00:00:00Z",
        next_search_at: "2026-11-01T01:00:00Z",
      },
    }),
  );
  assert.equal(waiting.label, "No matching release yet");
  assert.equal(waiting.detail, "Next check now");
  const rejected = requestProgress(
    request({
      activity: {
        ...activity,
        last_search_at: "2026-11-01T00:00:00Z",
        next_search_at: "2026-11-01T01:00:00Z",
        last_search: { found: 16, usable: 0, rejected: 16, reason: "language_mismatch" },
      },
    }),
  );
  assert.match(
    rejected.detail ?? "",
    /^16 found, mostly: language does not match\. Next check now$/,
  );
  const empty = requestProgress(
    request({
      activity: {
        ...activity,
        last_search_at: "2026-11-01T00:00:00Z",
        last_search: { found: 0, usable: 0, rejected: 0, reason: null },
      },
    }),
  );
  assert.equal(empty.detail, "Nothing found");
  const unconfirmed = requestProgress(
    request({ activity: { ...activity, monitor_error: "automatic_identity_review" } }),
  );
  assert.equal(unconfirmed.label, "Choose a release");
  assert.equal(unconfirmed.detail, "None could be confirmed automatically.");
});

test("requests without a library folder say where to add one", () => {
  const adult = requestProgress(
    request({
      protected: true,
      automatic_acquisition: false,
      reason: "library_folder_unavailable",
    }),
  );
  assert.equal(adult.label, "No protected library");
  assert.equal(adult.detail, "Add one in Settings → Libraries.");
  assert.equal(adult.tone, "blocked");
  assert.equal(
    requestProgress(request({ automatic_acquisition: false, reason: "library_folder_unavailable" }))
      .label,
    "No library folder",
  );
});

test("states the recovery for failures", () => {
  const failed = requestProgress(
    request({ status: "needs_attention", reason: "download_failed", download }),
  );
  assert.equal(failed.tone, "attention");
  assert.equal(failed.step, 1);
  assert.equal(failed.label, "Download failed");
  assert.equal(
    requestProgress(request({ status: "needs_attention", reason: "provider_unavailable" })).step,
    0,
  );
});

test("stuck automatic requests say when the next try happens", () => {
  const soon = new Date();
  soon.setMinutes(soon.getMinutes() + 30);
  const progress = requestProgress(
    request({ status: "needs_attention", reason: "download_failed", retry_at: soon.toISOString() }),
  );
  assert.equal(progress.label, "Download failed");
  assert.equal(progress.tone, "blocked");
  assert.match(progress.detail ?? "", /^Trying again in (29|30) min$/);
  const tryAt = (offset: number) =>
    requestProgress(
      request({ status: "needs_attention", retry_at: new Date(Date.now() + offset).toISOString() }),
    ).detail ?? "";
  assert.match(tryAt(3 * 86_400_000), /^Trying again on \D+.* at \d{1,2}:\d{2}/);
  assert.match(tryAt(86_400_000), /^Trying again (today|tomorrow) at \d{1,2}:\d{2}/);
  assert.doesNotMatch(tryAt(60 * 86_400_000), / at \d/);
  assert.equal(
    requestProgress(
      request({
        status: "monitoring",
        reason: "automatic_retry",
        activity: { ...activity, searching: true },
      }),
    ).label,
    "Trying again",
  );
});

test("partly finished requests say what is still missing", () => {
  const activity = {
    monitor_error: null,
    target_library: "Series",
    last_search: null,
    last_search_at: "2026-01-01T10:00:00Z",
    next_search_at: null,
    policy: {},
  } as never;
  const label = (episode_summary: object | null) =>
    requestProgress(request({ status: "monitoring", activity, episode_summary } as never)).label;
  assert.equal(label(null), "No matching release yet");
  assert.equal(label({ total: 6, released: 6, available: 0 }), "No matching release yet");
  assert.equal(label({ total: 6, released: 6, available: 5 }), "Looking for 1 missing episode");
  assert.equal(label({ total: 6, released: 6, available: 3 }), "Looking for 3 missing episodes");
  assert.equal(label({ total: 6, released: 4, available: 4 }), "Waiting for new episodes");
});

test("a book still missing a requested language names it", () => {
  const activity = {
    monitor_error: null,
    target_library: "Books",
    last_search: null,
    last_search_at: "2026-01-01T10:00:00Z",
    next_search_at: null,
    policy: {},
  } as never;
  const label = (library_languages: string[]) =>
    requestProgress(
      request({
        kind: "book",
        status: "monitoring",
        activity,
        languages: ["de", "en"],
        library_languages,
      }),
    ).label;
  assert.equal(label([]), "No matching release yet");
  assert.equal(label(["de"]), "Looking for English");
});

test("names every kind of pack", () => {
  const traits = (value: object) =>
    ({ season: null, last_season: null, complete_series: false, episodes: [], ...value }) as never;
  assert.equal(packLabel(traits({ season: 2 })), "Season 2 pack");
  assert.equal(packLabel(traits({ season: 1, last_season: 3 })), "Seasons 1\u20133");
  assert.equal(packLabel(traits({ complete_series: true })), "Complete series");
  assert.equal(packLabel(traits({ season: 1, episodes: [1, 2] })), "2 episodes");
  assert.equal(packLabel(traits({ season: 1, episodes: [4] })), null);
  assert.equal(packLabel(null), null);
});

test("describes releases in plain terms", () => {
  assert.deepEqual(
    releaseFacts({
      title: "movie",
      year: 2026,
      season: null,
      last_season: null,
      complete_series: false,
      episodes: [],
      resolution: 2160,
      source: "remux",
      codec: "hevc",
      hdr: "dolby_vision_hdr",
      audio: "true_hd_atmos",
      channels: "7.1",
      service: null,
      group: "GRP",
      languages: ["en", "de"],
      includes_original: true,
      subtitled: false,
      edition: "Extended",
      proper: false,
      disc_image: false,
      three_d: false,
      hardcoded: false,
      upscaled: false,
      poor_audio: false,
      uncensored: false,
    }),
    ["4K", "Remux", "HEVC", "Dolby Vision + HDR", "Extended", "TrueHD Atmos 7.1", "EN + DE", "GRP"],
  );
  assert.deepEqual(releaseFacts(null), []);
  assert.equal(formatBytes(7_200_000_000), "7.2 GB");
  assert.equal(formatBytes(300_000_000), "300 MB");
  assert.equal(scoreLabel("language_dub_only"), "Dub only");
});

test("the AI note the server attaches is shown as is", () => {
  const assistant = {
    task: "release_names" as const,
    result: "names_found" as const,
    summary: "Searching for Shingeki no Kyojin.",
    created_at: "2026-11-12T00:00:00Z",
  };
  assert.equal(requestAssistantNote(request({ assistant })), "Searching for Shingeki no Kyojin.");
  assert.equal(requestAssistantNote(request({})), null);
});

test("a download being checked before import is not an error", () => {
  const progress = requestProgress(
    request({ status: "needs_attention", reason: "import_quality_check", download }),
  );
  assert.equal(progress.label, "Checking files");
  assert.equal(progress.step, 2);
  assert.equal(progress.tone, "working");
});
