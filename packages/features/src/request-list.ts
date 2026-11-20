import type { MediaRequest } from "@foxytail/contracts";
import { requestGroup, requestGroupLabels, type RequestGroup } from "./acquisition-status.ts";

export const requestSortLabels = {
  status: "Status",
  updated: "Last activity",
  requested: "Newest requests",
  title: "Title",
} as const;
export type RequestSort = keyof typeof requestSortLabels;

const groupRank = Object.fromEntries(
  Object.keys(requestGroupLabels).map((group, index) => [group, index]),
) as Record<RequestGroup, number>;

const activeRank: Record<string, number> = {
  downloading: 0,
  importing: 1,
  validating: 2,
  selected: 3,
  submitted: 4,
};

function time(value: string) {
  return new Date(value).getTime() || 0;
}

function byStatus(left: MediaRequest, right: MediaRequest) {
  const group = groupRank[requestGroup(left)] - groupRank[requestGroup(right)];
  if (group) return group;
  const automatic = Number(left.automatic) - Number(right.automatic);
  if (automatic) return automatic;
  const stage = (activeRank[left.status] ?? 9) - (activeRank[right.status] ?? 9);
  if (stage) return stage;
  const ahead = (left.download?.ahead ?? 0) - (right.download?.ahead ?? 0);
  if (ahead) return ahead;
  return time(right.updated_at) - time(left.updated_at);
}

const comparators: Record<RequestSort, (left: MediaRequest, right: MediaRequest) => number> = {
  status: byStatus,
  updated: (left, right) => time(right.updated_at) - time(left.updated_at),
  requested: (left, right) => time(right.created_at) - time(left.created_at),
  title: (left, right) => left.title.localeCompare(right.title),
};

export type RequestListFilter = {
  query: string;
  groups: readonly RequestGroup[];
  kinds: readonly string[];
};

export function requestList(
  requests: readonly MediaRequest[],
  filter: RequestListFilter,
  sort: RequestSort,
) {
  const search = filter.query.trim().toLocaleLowerCase();
  return requests
    .filter(
      (request) =>
        (!search ||
          request.title.toLocaleLowerCase().includes(search) ||
          (request.requested_by ?? []).some((name) => name.toLocaleLowerCase().includes(search))) &&
        (!filter.groups.length || filter.groups.includes(requestGroup(request))) &&
        (!filter.kinds.length || filter.kinds.includes(request.kind)),
    )
    .sort(comparators[sort]);
}

export function requestGroupCounts(requests: readonly MediaRequest[]) {
  const counts = Object.fromEntries(
    Object.keys(requestGroupLabels).map((group) => [group, 0]),
  ) as Record<RequestGroup, number>;
  for (const request of requests) counts[requestGroup(request)]++;
  return counts;
}

export function requestOrigin(request: MediaRequest) {
  if (request.automatic) return request.upgrade ? "Automatic upgrade" : "Added automatically";
  const names = request.requested_by ?? [];
  return names.length ? `Requested by ${names.join(", ")}` : null;
}

export function requestAge(value: string, now = Date.now()) {
  const minutes = Math.round((now - time(value)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return new Date(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
