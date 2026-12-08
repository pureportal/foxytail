import type { Api } from "@foxytail/sdk";
import type { reactNativePlayBilling } from "@pureportal/react-native-play-billing";
import type { YouTube } from "./youtube/YouTube";
import type { YoutubeSettings } from "./settings/YouTubeSetup";

export type PlayBilling = ReturnType<typeof reactNativePlayBilling>;

export type Distribution = {
  channel: "web" | "google-play";
  youtube: { YouTube: typeof YouTube; YoutubeSettings: typeof YoutubeSettings } | null;
  playBilling: ((api: Api, hubUrl: string) => PlayBilling) | null;
  appUpdates: typeof import("./AppUpdates") | null;
};
