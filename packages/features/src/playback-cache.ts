import type { components } from "@foxytail/contracts";

type CachePolicy = components["schemas"]["CachePolicy"];

export type PlaybackCacheDraft = { limit: string; reserve: string; retention: string };

const gibibyte = 1024 ** 3;

export function gibibytes(bytes: number, digits: number) {
  return `${(bytes / gibibyte).toFixed(digits)} GiB`;
}

export function playbackCacheDraft(policy: CachePolicy): PlaybackCacheDraft {
  return {
    limit: String(policy.max_bytes / gibibyte),
    reserve: String(policy.min_free_bytes / gibibyte),
    retention: String(policy.retention_seconds / 3600),
  };
}

export function playbackCacheInput(draft: PlaybackCacheDraft, policy: CachePolicy): CachePolicy {
  return {
    max_bytes: Math.round(Number(draft.limit) * gibibyte),
    min_free_bytes: Math.round(Number(draft.reserve) * gibibyte),
    retention_seconds: Math.round(Number(draft.retention) * 3600),
    revision: policy.revision,
  };
}

export function playbackCacheChanged(draft: PlaybackCacheDraft, policy: CachePolicy) {
  const input = playbackCacheInput(draft, policy);
  return (
    input.max_bytes !== policy.max_bytes ||
    input.min_free_bytes !== policy.min_free_bytes ||
    input.retention_seconds !== policy.retention_seconds
  );
}
