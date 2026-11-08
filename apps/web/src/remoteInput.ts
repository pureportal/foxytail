import { returnToParentRoute } from "./routes";

const televisionAgent =
  /\b(?:smart-?tv|web0s|webos|tizen|bravia|hbbtv|netcast|vidaa|crkey|aft[a-z]{1,4}|android tv|googletv)\b/i;

export const televisionBrowser =
  typeof navigator !== "undefined" && televisionAgent.test(navigator.userAgent);

const controllerEvents = new WeakSet<Event>();

export function fromRemote(event: Event | { nativeEvent: Event }) {
  return (
    televisionBrowser || controllerEvents.has("nativeEvent" in event ? event.nativeEvent : event)
  );
}

export function sendControllerKey(
  type: "keydown" | "keyup",
  key: string,
  init: KeyboardEventInit = {},
) {
  const target =
    document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
  const event = new KeyboardEvent(type, {
    key,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  });
  controllerEvents.add(event);
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

const backKeys = new Set(["GoBack", "BrowserBack", "XF86Back"]);
const webosBack = 461;
const tizenBack = 10009;

export function isBackKey(event: KeyboardEvent) {
  return backKeys.has(event.key) || event.keyCode === webosBack || event.keyCode === tizenBack;
}

export function goBack() {
  return sendControllerKey("keydown", "Escape") || returnToParentRoute();
}
