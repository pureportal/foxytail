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
    subscriberCount: [1_250_000, 84_300, 512_000, 9_870, 231_000, 47_500, 3_400_000, 128_000][
      index
    ],
    videoCount: [320, 141, 88, 42, 260, 75, 1_900, 64][index],
  }));
  const videos = titles.map((title, index) => {
    const owner = channels[index % channels.length]!;
    return {
      id: videoId(index),
      title,
      channelId: owner.id,
      channelTitle: owner.title,
      channelAvatar: owner.avatar,
      thumbnail: art.thumbnails[index],
      publishedAt: new Date(Date.now() - (index * 0.6 + 0.001) * day).toISOString(),
      durationSeconds: title.startsWith("Live") ? null : 180 + ((index * 397) % 3_400),
      viewCount: title.startsWith("Premiere") ? null : 1_200 + ((index * 73_421) % 2_400_000),
      live: title.startsWith("Live") ? "live" : title.startsWith("Premiere") ? "upcoming" : "none",
      scheduledAt: title.startsWith("Premiere")
        ? new Date(Date.now() + 2 * day).toISOString()
        : null,
      progressSeconds: index === 1 ? 600 : index === 3 ? 240 : index === 5 ? 3_000 : null,
      watched: index === 5,
    };
  });
  const playlists = [0, 2, 4, 6].map((index) => ({
    id: `PLfixture${index}`,
    title: ["Focus music", "Weekend cooking", "Long rides", "Space explained"][index / 2]!,
    channelId: channels[index]!.id,
    channelTitle: channels[index]!.title,
    thumbnail: art.thumbnails[index],
    itemCount: [24, 12, 9, 31][index / 2]!,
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
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    if (!/^\/(youtube-|settings\/youtube)/.test(path)) return route.fallback();
    const account = () => ({
      configured: state.configured,
      profile: state.signedIn
        ? { channelId: channels[2]!.id, name: "Riley Morgan", avatar: art.avatars[2] }
        : null,
      signIn:
        state.started && !state.signedIn
          ? {
              code: "WXYZ-KLMN",
              url: "https://www.google.com/device",
              expiresAt: new Date(Date.now() + 600_000).toISOString(),
              intervalSeconds: 2,
            }
          : null,
    });
    if (path === "/settings/youtube")
      return route.fulfill({
        json: state.configured
          ? { configured: true, clientId: "123456789012-abcdefgh.apps.googleusercontent.com" }
          : { configured: false, clientId: null },
      });
    if (path === "/settings/youtube-account") {
      if (request.method() === "DELETE") {
        state.signedIn = false;
        state.started = false;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: account() });
    }
    if (path === "/youtube-sign-ins" || path === "/youtube-sign-ins/current") {
      state.started = request.method() !== "DELETE";
      return request.method() === "DELETE"
        ? route.fulfill({ status: 204 })
        : route.fulfill({ json: account() });
    }
    if (path === "/youtube-sign-ins/poll") {
      state.polls += 1;
      if (state.polls >= 2) state.signedIn = true;
      return route.fulfill({ json: account() });
    }
    if (path === "/youtube-videos/home")
      return route.fulfill({
        json: {
          continueWatching: [videos[1], videos[3]],
          popular: [...videos.slice(6), ...videos.slice(0, 4)],
        },
      });
    if (path === "/youtube-videos/feed")
      return route.fulfill({ json: { items: videos, nextCursor: null } });
    if (path === "/youtube-subscriptions")
      return route.fulfill({
        json: {
          items: [...channels].sort((left, right) => left.title.localeCompare(right.title)),
          nextCursor: null,
        },
      });
    if (path === "/youtube-videos/library")
      return route.fulfill({
        json: { history: videos.slice(0, 6), liked: videos.slice(4, 12), playlists },
      });
    if (path === "/youtube-videos/history")
      return route.fulfill({ json: { items: videos.slice(0, 12), nextCursor: null } });
    if (path === "/youtube-videos/search")
      return route.fulfill({
        json: {
          channels: channels.slice(0, 3),
          playlists: playlists.slice(0, 2),
          videos: videos.slice(0, 9),
          nextCursor: "next-page",
        },
      });
    const playlistMatch = /^\/youtube-playlists\/([^/]+)$/.exec(path);
    if (playlistMatch) {
      const id = playlistMatch[1];
      return route.fulfill({
        json: {
          playlist:
            id === "liked" ? null : (playlists.find((item) => item.id === id) ?? playlists[0]),
          items: videos.slice(0, 9),
          nextCursor: null,
        },
      });
    }
    const channelMatch = /^\/youtube-channels\/([^/]+)(\/videos|\/playlists|\/subscription)?$/.exec(
      path,
    );
    if (channelMatch) {
      const [, id, part] = channelMatch;
      const owner = channels.find((item) => item.id === id || item.handle === id) ?? channels[0]!;
      const uploads = videos.filter((item) => item.channelId === owner.id);
      if (part === "/subscription")
        return route.fulfill({ json: { subscribed: request.postDataJSON().subscribed } });
      if (part === "/playlists")
        return route.fulfill({
          json: {
            items: playlists.filter((item) => item.channelId === owner.id),
            nextCursor: null,
          },
        });
      if (part === "/videos") {
        const kind = url.searchParams.get("kind");
        return route.fulfill({
          json: {
            items: kind === "videos" ? uploads : kind === "live" ? uploads.slice(0, 1) : [],
            nextCursor: null,
          },
        });
      }
      return route.fulfill({
        json: {
          channel: owner,
          subscribed: owner.id !== channels[7]!.id,
          videos: { items: uploads, nextCursor: null },
        },
      });
    }
    const videoMatch = /^\/youtube-videos\/([^/]+)(\/progress|\/rating)?$/.exec(path);
    if (videoMatch) {
      const [, id, part] = videoMatch;
      if (part === "/progress") {
        if (request.method() === "PUT") state.progress.push(request.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      if (part === "/rating")
        return route.fulfill({ json: { rating: request.postDataJSON().rating } });
      const found = videos.find((item) => item.id === id) ?? videos[0]!;
      const owner = channels.find((item) => item.id === found.channelId)!;
      return route.fulfill({
        json: {
          video: found,
          description: `${found.title}, recorded in one take.\n\nTracklist\n0:00 Sunrise\n4:10 Coffee\n8:30 Deep work\n12:05 Wind down\n\nSupport the channel: https://example.com/support\nGear list: https://example.com/gear`,
          likeCount: 3_100 + found.title.length * 97,
          commentCount: 120,
          tags: ["lofi", "study", "focus", "calm"],
          chapters: [
            { startSeconds: 0, title: "Sunrise" },
            { startSeconds: 250, title: "Coffee" },
            { startSeconds: 510, title: "Deep work" },
            { startSeconds: 725, title: "Wind down" },
          ],
          embeddable: true,
          channel: owner,
          subscribed: false,
          rating: "none",
          moreFromChannel: videos.filter((item) => item.id !== found.id).slice(0, 8),
        },
      });
    }
    return route.fulfill({ status: 501, json: { code: "unhandled_youtube_fixture" } });
  });
  return { state, videos, channels, playlists };
}
