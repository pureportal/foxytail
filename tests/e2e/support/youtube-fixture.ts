import type { Page } from "@playwright/test";
import { designFixture } from "./design-fixture";

const channelNames = [
  "Lofi Workshop",
  "Northern Kitchen",
  "Pixel Garage",
  "Field Notes",
  "Open Road Cycling",
  "Studio Brass",
  "Deep Space Daily",
  "Paper Crafts",
];

const titles = [
  "Morning focus mix",
  "Rainy night study session",
  "Sourdough from scratch in one day",
  "Restoring a 1989 handheld console",
  "Walking the Highland coast",
  "Climbing the Stelvio pass by bike",
  "Big band arrangement breakdown",
  "What the new telescope just saw",
  "Folding a paper crane that flaps",
  "Coffee shop ambience with soft jazz",
  "Five weeknight pasta dinners",
  "Building a tiny arcade cabinet",
  "A quiet day in the archive",
  "Gravel bikes explained in ten minutes",
  "Live: Sunday rehearsal",
  "Premiere: Comet season",
  "Pop-up cards for beginners",
  "Late night synth wave",
];

const day = 86_400_000;

function channelId(index: number) {
  return `UC${String(index).padStart(2, "0")}${"abcdefghijklmnopqrst".slice(0, 20)}`;
}

function videoId(index: number) {
  return `vid${String(index).padStart(8, "0")}`;
}

export type YoutubeFixtureState = {
  configured: boolean;
  started: boolean;
  signedIn: boolean;
  polls: number;
  progress: unknown[];
};

export async function youtubeFixture(page: Page, initial: Partial<YoutubeFixtureState> = {}) {
  await designFixture(page);
  const art = await page.evaluate(
    ({ titles, names }) => {
      const canvas = document.createElement("canvas");
      const draw = (width: number, height: number, hue: number, label: string, round = false) => {
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d")!;
        const sky = context.createLinearGradient(0, 0, width, height);
        sky.addColorStop(0, `hsl(${hue} 55% 52%)`);
        sky.addColorStop(1, `hsl(${hue + 40} 60% 18%)`);
        context.fillStyle = sky;
        context.fillRect(0, 0, width, height);
        context.fillStyle = `hsl(${hue + 180} 70% 75% / 0.55)`;
        context.beginPath();
        context.arc(width * 0.72, height * 0.38, Math.min(width, height) * 0.26, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "rgba(255,255,255,0.92)";
        context.font = `700 ${Math.round(height * (round ? 0.42 : 0.12))}px system-ui, sans-serif`;
        context.textAlign = round ? "center" : "left";
        context.textBaseline = round ? "middle" : "alphabetic";
        if (round) context.fillText(label.slice(0, 1), width / 2, height / 2);
        else context.fillText(label.split(" ").slice(0, 3).join(" "), width * 0.06, height * 0.86);
        return canvas.toDataURL("image/jpeg", 0.82);
      };
      return {
        thumbnails: titles.map((title, index) => draw(640, 360, (index * 47) % 360, title)),
        avatars: names.map((name, index) => draw(176, 176, (index * 61 + 20) % 360, name, true)),
        banners: names.map((name, index) => draw(2120, 351, (index * 61 + 20) % 360, name)),
      };
    },
    { titles, names: channelNames },
  );
  const channels = channelNames.map((title, index) => ({
    id: channelId(index),
    title,
    avatar: art.avatars[index],
    handle: `@${title.toLowerCase().replace(/[^a-z]/g, "")}`,
    description: `${title} publishes calm, carefully made videos every week. New uploads on Tuesdays and Fridays.`,
    banner: art.banners[index],
    subscriber_count: [1_250_000, 84_300, 512_000, 9_870, 231_000, 47_500, 3_400_000, 128_000][
      index
    ],
    video_count: [320, 141, 88, 42, 260, 75, 1_900, 64][index],
  }));
  const videos = titles.map((title, index) => {
    const owner = channels[index % channels.length]!;
    return {
      id: videoId(index),
      title,
      channel_id: owner.id,
      channel_title: owner.title,
      channel_avatar: owner.avatar,
      thumbnail: art.thumbnails[index],
      published_at: new Date(Date.now() - (index * 0.6 + 0.1) * day).toISOString(),
      duration_seconds: title.startsWith("Live") ? null : 180 + ((index * 397) % 3_400),
      view_count: title.startsWith("Premiere") ? null : 1_200 + ((index * 73_421) % 2_400_000),
      live: title.startsWith("Live") ? "live" : title.startsWith("Premiere") ? "upcoming" : "none",
      scheduled_at: title.startsWith("Premiere")
        ? new Date(Date.now() + 2 * day).toISOString()
        : null,
      progress_seconds: index === 1 ? 600 : index === 3 ? 240 : index === 5 ? 3_000 : null,
      watched: index === 5,
    };
  });
  const playlists = [0, 2, 4, 6].map((index) => ({
    id: `PLfixture${index}`,
    title: ["Focus music", "Weekend cooking", "Long rides", "Space explained"][index / 2]!,
    channel_id: channels[index]!.id,
    channel_title: channels[index]!.title,
    thumbnail: art.thumbnails[index],
    item_count: [24, 12, 9, 31][index / 2]!,
    description: "A hand-picked collection.",
  }));
  const state: YoutubeFixtureState = {
    configured: true,
    started: false,
    signedIn: false,
    polls: 0,
    progress: [],
    ...initial,
  };
  await page.route("https://www.youtube.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><body style='margin:0;background:#0f0f0f'></body>",
    }),
  );
  await page.route("**/api/v1/youtube/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1/youtube", "");
    const account = () => ({
      configured: state.configured,
      profile: state.signedIn
        ? { channel_id: channels[2]!.id, name: "Riley Morgan", avatar: art.avatars[2] }
        : null,
      sign_in:
        state.started && !state.signedIn
          ? {
              code: "WXYZ-KLMN",
              url: "https://www.google.com/device",
              expires_at: new Date(Date.now() + 600_000).toISOString(),
              interval_seconds: 2,
            }
          : null,
    });
    if (path === "/setup")
      return route.fulfill({
        json: state.configured
          ? { configured: true, client_id: "123456789012-abcdefgh.apps.googleusercontent.com" }
          : { configured: false, client_id: null },
      });
    if (path === "/account") {
      if (request.method() === "DELETE") {
        state.signedIn = false;
        state.started = false;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: account() });
    }
    if (path === "/sign-in") {
      state.started = request.method() !== "DELETE";
      return request.method() === "DELETE"
        ? route.fulfill({ status: 204 })
        : route.fulfill({ json: account() });
    }
    if (path === "/sign-in/poll") {
      state.polls += 1;
      if (state.polls >= 2) state.signedIn = true;
      return route.fulfill({ json: account() });
    }
    if (path === "/home")
      return route.fulfill({
        json: {
          continue_watching: [videos[1], videos[3]],
          popular: [...videos.slice(6), ...videos.slice(0, 4)],
        },
      });
    if (path === "/feed") return route.fulfill({ json: videos });
    if (path === "/subscriptions")
      return route.fulfill({
        json: [...channels].sort((left, right) => left.title.localeCompare(right.title)),
      });
    if (path === "/library")
      return route.fulfill({
        json: { history: videos.slice(0, 6), liked: videos.slice(4, 12), playlists },
      });
    if (path === "/history") return route.fulfill({ json: videos.slice(0, 12) });
    if (path === "/search")
      return route.fulfill({
        json: {
          channels: channels.slice(0, 3),
          playlists: playlists.slice(0, 2),
          videos: videos.slice(0, 9),
          next: "next-page",
        },
      });
    const playlistMatch = /^\/playlists\/([^/]+)$/.exec(path);
    if (playlistMatch) {
      const id = playlistMatch[1];
      return route.fulfill({
        json: {
          playlist:
            id === "liked" ? null : (playlists.find((item) => item.id === id) ?? playlists[0]),
          items: videos.slice(0, 9),
          next: null,
        },
      });
    }
    const channelMatch = /^\/channels\/([^/]+)(\/videos|\/playlists|\/subscription)?$/.exec(path);
    if (channelMatch) {
      const [, id, part] = channelMatch;
      const owner = channels.find((item) => item.id === id || item.handle === id) ?? channels[0]!;
      const uploads = videos.filter((item) => item.channel_id === owner.id);
      if (part === "/subscription")
        return route.fulfill({ json: { subscribed: request.postDataJSON().subscribed } });
      if (part === "/playlists")
        return route.fulfill({
          json: { items: playlists.filter((item) => item.channel_id === owner.id), next: null },
        });
      if (part === "/videos") {
        const kind = url.searchParams.get("kind");
        return route.fulfill({
          json: {
            items: kind === "videos" ? uploads : kind === "live" ? uploads.slice(0, 1) : [],
            next: null,
          },
        });
      }
      return route.fulfill({
        json: {
          channel: owner,
          subscribed: owner.id !== channels[7]!.id,
          videos: { items: uploads, next: null },
        },
      });
    }
    const videoMatch = /^\/videos\/([^/]+)(\/progress|\/rating)?$/.exec(path);
    if (videoMatch) {
      const [, id, part] = videoMatch;
      if (part === "/progress") {
        if (request.method() === "PUT") state.progress.push(request.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      if (part === "/rating") return route.fulfill({ status: 204 });
      const found = videos.find((item) => item.id === id) ?? videos[0]!;
      const owner = channels.find((item) => item.id === found.channel_id)!;
      return route.fulfill({
        json: {
          video: found,
          description: `${found.title}, recorded in one take.\n\nTracklist\n0:00 Sunrise\n4:10 Coffee\n8:30 Deep work\n12:05 Wind down\n\nSupport the channel: https://example.com/support\nGear list: https://example.com/gear`,
          like_count: 3_100 + found.title.length * 97,
          comment_count: 120,
          tags: ["lofi", "study", "focus", "calm"],
          chapters: [
            { start_seconds: 0, title: "Sunrise" },
            { start_seconds: 250, title: "Coffee" },
            { start_seconds: 510, title: "Deep work" },
            { start_seconds: 725, title: "Wind down" },
          ],
          embeddable: true,
          channel: owner,
          subscribed: false,
          rating: "none",
          more_from_channel: videos.filter((item) => item.id !== found.id).slice(0, 8),
        },
      });
    }
    return route.fulfill({ status: 501, json: { error: "unhandled_youtube_fixture" } });
  });
  return { state, videos, channels, playlists };
}
