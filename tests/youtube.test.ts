import assert from "node:assert/strict";
import test from "node:test";
import type { YoutubeVideo } from "@foxytail/contracts";
import {
  descriptionParts,
  parseYoutubeLink,
  readYoutubeView,
  youtubeDuration,
  youtubeFeedGroups,
  youtubeMeta,
  youtubeProgress,
  youtubeRegion,
  youtubeRemaining,
  youtubeRoute,
  youtubeShareUrl,
  youtubeStart,
} from "../packages/features/src/youtube.ts";

function video(overrides: Partial<YoutubeVideo> = {}): YoutubeVideo {
  return {
    id: "dQw4w9WgXcQ",
    title: "Video",
    channel_id: "UCuAXFkgsw1L7xaCfnd5JJOw",
    channel_title: "Channel",
    live: "none",
    watched: false,
    ...overrides,
  };
}

test("YouTube links open the matching view", () => {
  assert.deepEqual(parseYoutubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s"), {
    kind: "watch",
    video: "dQw4w9WgXcQ",
    list: null,
    start: 90,
  });
  assert.deepEqual(parseYoutubeLink("youtu.be/dQw4w9WgXcQ?list=PL1234567890"), {
    kind: "watch",
    video: "dQw4w9WgXcQ",
    list: "PL1234567890",
    start: null,
  });
  assert.equal(parseYoutubeLink("https://youtube.com/shorts/dQw4w9WgXcQ")?.kind, "watch");
  assert.deepEqual(parseYoutubeLink("https://www.youtube.com/playlist?list=PL1234567890"), {
    kind: "playlist",
    list: "PL1234567890",
  });
  assert.deepEqual(parseYoutubeLink("https://www.youtube.com/@Veritasium/streams"), {
    kind: "channel",
    channel: "@Veritasium",
    tab: "live",
  });
  assert.deepEqual(parseYoutubeLink("@Veritasium"), {
    kind: "channel",
    channel: "@Veritasium",
    tab: "videos",
  });
  assert.equal(parseYoutubeLink("programming"), null);
  assert.equal(parseYoutubeLink("https://example.com/watch?v=dQw4w9WgXcQ"), null);
});

test("YouTube routes survive a round trip", () => {
  const views = [
    { kind: "home" },
    { kind: "library" },
    { kind: "watch", video: "dQw4w9WgXcQ", list: "PL1234567890", start: 42 },
    { kind: "channel", channel: "UCuAXFkgsw1L7xaCfnd5JJOw", tab: "shorts" },
    { kind: "playlist", list: "liked" },
    { kind: "results", query: "lofi beats" },
  ] as const;
  for (const view of views) {
    const route = youtubeRoute(view);
    assert.deepEqual(readYoutubeView(route.detail, route.search), view);
  }
  assert.deepEqual(readYoutubeView("watch", "?v=bad"), { kind: "home" });
});

test("YouTube times and counts read naturally", () => {
  assert.equal(youtubeStart("90"), 90);
  assert.equal(youtubeStart("1h2m3s"), 3723);
  assert.equal(youtubeStart("abc"), null);
  assert.equal(youtubeDuration(253), "4:13");
  assert.equal(youtubeDuration(3723), "1:02:03");
  const now = Date.parse("2026-11-12T12:00:00Z");
  assert.equal(
    youtubeMeta(video({ view_count: 1_250_000, published_at: "2026-11-09T12:00:00Z" }), now),
    "1.3M views · 3 days ago",
  );
  assert.equal(youtubeMeta(video({ live: "live", view_count: 10 }), now), "Live now");
  assert.equal(youtubeProgress(video({ progress_seconds: 30, duration_seconds: 120 })), 25);
  assert.equal(youtubeProgress(video({ watched: true })), 100);
  assert.equal(youtubeRegion("de-DE"), "DE");
  assert.equal(youtubeRegion("en"), undefined);
});

test("Descriptions link timestamps and addresses", () => {
  assert.deepEqual(descriptionParts("Intro 1:05 see https://example.com/a."), [
    { kind: "text", text: "Intro " },
    { kind: "time", text: "1:05", seconds: 65 },
    { kind: "text", text: " see " },
    { kind: "link", text: "https://example.com/a", href: "https://example.com/a" },
    { kind: "text", text: "." },
  ]);
  assert.deepEqual(descriptionParts("1:02:03")[0], {
    kind: "time",
    text: "1:02:03",
    seconds: 3723,
  });
});

test("Feeds group uploads by day and show time left", () => {
  const now = new Date(2026, 10, 12, 15, 0).getTime();
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const groups = youtubeFeedGroups(
    [
      video({ id: "a", published_at: at(0.1) }),
      video({ id: "b", published_at: at(1) }),
      video({ id: "c", published_at: at(3) }),
      video({ id: "d", published_at: at(12) }),
      video({ id: "e", published_at: at(90) }),
    ],
    now,
  );
  assert.deepEqual(
    groups.map((group) => [group.label, group.videos.map((item) => item.id)]),
    [
      ["Today", ["a"]],
      ["Yesterday", ["b"]],
      ["This week", ["c"]],
      ["This month", ["d"]],
      ["Earlier", ["e"]],
    ],
  );
  assert.equal(
    youtubeRemaining(video({ progress_seconds: 600, duration_seconds: 1500 })),
    "15 min left",
  );
  assert.equal(youtubeRemaining(video({ progress_seconds: 5, duration_seconds: 1500 })), null);
});

test("Share links start at the current position after the first seconds", () => {
  assert.equal(youtubeShareUrl("dQw4w9WgXcQ", null), "https://youtu.be/dQw4w9WgXcQ");
  assert.equal(youtubeShareUrl("dQw4w9WgXcQ", 4.9), "https://youtu.be/dQw4w9WgXcQ");
  assert.equal(youtubeShareUrl("dQw4w9WgXcQ", 83.7), "https://youtu.be/dQw4w9WgXcQ?t=83");
});
