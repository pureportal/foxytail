import { YouTube } from "./youtube/YouTube";
import { YoutubeSettings } from "./settings/YouTubeSetup";
import * as appUpdates from "./AppUpdates";
import type { Distribution } from "./distributionTypes";

export const distribution: Distribution = {
  channel: "web",
  youtube: { YouTube, YoutubeSettings },
  playBilling: null,
  appUpdates,
};
