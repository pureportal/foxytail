import type { components } from "@foxytail/contracts";

type CachePolicy = components["schemas"]["CachePolicy"];

export type PlaybackCacheDraft = { limit: string; reserve: string; retention: string };

const gibibyte = 1024 ** 3;

export function gibibytes(bytes: number, digits: number) {
  return `${(bytes / gibibyte).toFixed(digits)} GiB`;
}

export function playbackCacheDraft(policy: CachePolicy): PlaybackCacheDraft {
  return {
    limit: String(policy.maxBytes / gibibyte),
    reserve: String(policy.minFreeBytes / gibibyte),
    retention: String(policy.retentionSeconds / 3600),
  };
}

export function playbackCacheInput(draft: PlaybackCacheDraft, policy: CachePolicy): CachePolicy {
  return {
    maxBytes: Math.round(Number(draft.limit) * gibibyte),
    minFreeBytes: Math.round(Number(draft.reserve) * gibibyte),
    retentionSeconds: Math.round(Number(draft.retention) * 3600),
    revision: policy.revision,
  };
}

export function playbackCacheChanged(draft: PlaybackCacheDraft, policy: CachePolicy) {
  const input = playbackCacheInput(draft, policy);
  return (
    input.maxBytes !== policy.maxBytes ||
    input.minFreeBytes !== policy.minFreeBytes ||
    input.retentionSeconds !== policy.retentionSeconds
  );
}
