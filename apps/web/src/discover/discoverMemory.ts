import type { DiscoverKind, DiscoverTarget } from "@foxytail/features";

const targetsKey = "foxytail.discover-titles";
const audioKey = "foxytail.request-audio";
const remembered = 30;

function readTargets(): DiscoverTarget[] {
  try {
    return JSON.parse(sessionStorage.getItem(targetsKey) ?? "[]") as DiscoverTarget[];
  } catch {
    return [];
  }
}

export function rememberDiscoverTarget(target: DiscoverTarget) {
  const others = readTargets().filter(
    ({ kind, item }) => kind !== target.kind || item.id !== target.item.id,
  );
  sessionStorage.setItem(targetsKey, JSON.stringify([target, ...others].slice(0, remembered)));
}

export function rememberedDiscoverTarget(kind: DiscoverKind, id: string) {
  return readTargets().find((target) => target.kind === kind && target.item.id === id) ?? null;
}

export function rememberRequestAudio(audio: string) {
  localStorage.setItem(audioKey, audio);
}

export function rememberedRequestAudio() {
  return localStorage.getItem(audioKey) ?? undefined;
}
