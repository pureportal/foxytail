import type { components } from "@foxytail/contracts";
import { auto_requests, auto_requests_update, type Api } from "@foxytail/sdk";

export type AutoRequestRule = components["schemas"]["AutoRequestRule"];
export type AutoRequestKind = components["schemas"]["AutoRequestKind"];
export type AutoRequestList = components["schemas"]["AutoRequestList"];
export type AutoRequestTarget = { kind: AutoRequestKind; list: AutoRequestList };

export const autoRequestTops = [5, 10, 20] as const;

export function autoRequestTarget(kind: string, list: string): AutoRequestTarget | null {
  if ((kind !== "movie" && kind !== "anime_movie") || (list !== "trending" && list !== "popular"))
    return null;
  return { kind, list };
}

export function findAutoRequest(rules: readonly AutoRequestRule[], target: AutoRequestTarget) {
  return rules.find((rule) => rule.kind === target.kind && rule.list === target.list) ?? null;
}

export function loadAutoRequests(api: Api) {
  return auto_requests(api);
}

export function saveAutoRequest(
  api: Api,
  target: AutoRequestTarget,
  enabled: boolean,
  top: number,
) {
  return auto_requests_update(api, target, { enabled, top });
}
