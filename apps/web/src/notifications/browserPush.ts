import {
  delete_push_subscription,
  get_push_options,
  register_push_subscription,
  type Api,
} from "@foxytail/sdk";
import { isWindows } from "../native";

const enabledKey = "foxytail.push";
const worker = "/push-worker.js";

export type BrowserPushState = "off" | "on" | "blocked";

export function browserPushSupported() {
  return !isWindows() && "serviceWorker" in navigator && "PushManager" in window;
}

export function browserPushState(account: string): BrowserPushState {
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && localStorage.getItem(enabledKey) === account
    ? "on"
    : "off";
}

async function subscribe(api: Api) {
  const { webKey } = await get_push_options(api);
  await navigator.serviceWorker.register(worker);
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: webKey });
}

async function register(api: Api, subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  await register_push_subscription(api, {
    subscription: {
      service: "web",
      endpoint: endpoint!,
      p256dh: keys!.p256dh!,
      auth: keys!.auth!,
    },
  });
}

export async function enableBrowserPush(api: Api, account: string): Promise<BrowserPushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  await register(api, await subscribe(api));
  localStorage.setItem(enabledKey, account);
  return "on";
}

export async function disableBrowserPush(api: Api): Promise<BrowserPushState> {
  localStorage.removeItem(enabledKey);
  await delete_push_subscription(api);
  const registration = await navigator.serviceWorker.getRegistration(worker);
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
  return "off";
}

export async function renewBrowserPush(api: Api, account: string) {
  if (!browserPushSupported() || browserPushState(account) !== "on") return;
  const registration = await navigator.serviceWorker.getRegistration(worker);
  const current = await registration?.pushManager.getSubscription();
  await register(api, current ?? (await subscribe(api)));
}
