import type { IconName } from "../Icon";
import { isWindows } from "../native";

export type SettingsPageName =
  | "Account"
  | "Appearance"
  | "Playback"
  | "Notifications"
  | "Ambient light"
  | "Libraries"
  | "Storage"
  | "Metadata"
  | "Downloader"
  | "Indexers"
  | "Requests"
  | "Quality"
  | "Naming"
  | "Users"
  | "Sign-in"
  | "Devices"
  | "Server"
  | "AI"
  | "YouTube"
  | "Activity"
  | "Monitoring"
  | "Connect an agent"
  | "Connected apps"
  | "Access tokens"
  | "Webhooks"
  | "Plan"
  | "About";

type Audience = "everyone" | "grown-up" | "admin" | "advanced";

type SettingsPage = {
  name: SettingsPageName;
  slug?: string;
  icon: IconName;
  audience: Audience;
  windowsOnly?: boolean;
  browserOnly?: boolean;
  device?: boolean;
};

const groups: { name: string; pages: SettingsPage[] }[] = [
  {
    name: "Personal",
    pages: [
      { name: "Account", icon: "user", audience: "everyone" },
      { name: "Appearance", icon: "palette", audience: "everyone" },
      { name: "Playback", icon: "play", audience: "everyone", device: true },
      { name: "Notifications", icon: "bell", audience: "everyone" },
      {
        name: "Ambient light",
        icon: "lightbulb",
        audience: "everyone",
        windowsOnly: true,
        device: true,
      },
    ],
  },
  {
    name: "Library",
    pages: [
      { name: "Libraries", icon: "library", audience: "admin" },
      { name: "Storage", icon: "disk", audience: "admin" },
      { name: "Metadata", icon: "tag", audience: "admin" },
    ],
  },
  {
    name: "Downloads",
    pages: [
      { name: "Downloader", icon: "download", audience: "admin" },
      { name: "Indexers", icon: "search", audience: "admin" },
      { name: "Requests", icon: "requests", audience: "admin" },
      { name: "Quality", icon: "filter", audience: "admin" },
      { name: "Naming", icon: "text", audience: "advanced" },
    ],
  },
  {
    name: "Access",
    pages: [
      { name: "Users", icon: "users", audience: "admin" },
      { name: "Sign-in", icon: "key", audience: "admin", browserOnly: true },
      { name: "Devices", icon: "devices", audience: "everyone" },
    ],
  },
  {
    name: "System",
    pages: [
      { name: "Server", icon: "server", audience: "admin" },
      { name: "AI", icon: "sparkles", audience: "admin" },
      ...(import.meta.env.FOXYTAIL_CHANNEL === "web"
        ? [{ name: "YouTube", icon: "youtube", audience: "admin" } as const]
        : []),
      { name: "Activity", icon: "history", audience: "admin" },
      { name: "Monitoring", icon: "activity", audience: "admin" },
      { name: "Plan", icon: "sparkles", audience: "everyone" },
      { name: "About", icon: "info", audience: "everyone" },
    ],
  },
  {
    name: "Agents",
    pages: [
      {
        name: "Connect an agent",
        slug: "connect-agent",
        icon: "link",
        audience: "grown-up",
        browserOnly: true,
      },
      { name: "Connected apps", icon: "panel", audience: "grown-up", browserOnly: true },
      { name: "Access tokens", icon: "key", audience: "grown-up", browserOnly: true },
      { name: "Webhooks", icon: "external", audience: "grown-up", browserOnly: true },
    ],
  },
];

export function settingsGroups(admin: boolean, advanced: boolean, shared: boolean, child: boolean) {
  return groups
    .map((group) => ({
      name: group.name,
      pages: group.pages.filter(
        (page) =>
          (!page.windowsOnly || isWindows()) &&
          (!page.browserOnly || !isWindows()) &&
          (!shared || page.device) &&
          (page.audience === "everyone" ||
            (page.audience === "grown-up" && !child) ||
            (admin && (page.audience === "admin" || advanced))),
      ),
    }))
    .filter((group) => group.pages.length);
}

export function settingsSlug(name: SettingsPageName) {
  const page = groups.flatMap((group) => group.pages).find((entry) => entry.name === name);
  return page?.slug ?? name.toLowerCase().replaceAll(" ", "-");
}
