import type { components } from "@foxytail/contracts";
import {
  auto_requests,
  auto_requests_update,
  franchises_auto_request,
  type Api,
} from "@foxytail/sdk";

export type AutoRequestRule = components["schemas"]["AutoRequestRule"];
export type AutoRequestKind = components["schemas"]["AutoRequestKind"];
export type AutoRequestList = components["schemas"]["AutoRequestList"];
export type AutoRequestTarget = { kind: AutoRequestKind; list: AutoRequestList };
export type AutoRequestSettings = { top: number; minimumRating: number | null };
export type FranchiseAutoRequest = components["schemas"]["FranchiseAutoRequest"];

export const autoRequestTops = [5, 10, 20] as const;
export const autoRequestRatings = [null, 6, 6.5, 7, 7.5, 8] as const;

const kinds: readonly string[] = ["movie", "anime_movie", "series", "anime"];
const lists: readonly string[] = ["trending", "popular", "new", "upcoming", "top_rated"];

export function autoRequestTarget(kind: string, list: string): AutoRequestTarget | null {
  if (!kinds.includes(kind) || !lists.includes(list)) return null;
  return { kind: kind as AutoRequestKind, list: list as AutoRequestList };
}

export function autoRequestRatingLabel(rating: number | null) {
  return rating === null ? "Any" : `${rating.toFixed(1)}+`;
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
  { top, minimumRating }: AutoRequestSettings,
) {
  return auto_requests_update(api, target, { enabled, top, minimum_rating: minimumRating });
}

export function saveFranchiseAutoRequest(api: Api, id: string, enabled: boolean) {
  return franchises_auto_request(api, { id }, { enabled });
}
