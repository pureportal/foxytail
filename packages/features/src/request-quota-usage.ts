import type { RequestQuotaUsage } from "@foxytail/contracts";

export function requestQuotaMessage(usage: RequestQuotaUsage | null): string | null {
  const limit = usage?.policy.daily_limit;
  if (limit == null) return null;
  if (limit === 0) return "New requests are disabled for this profile.";
  if (usage?.remaining === 0 && usage.next_available_at)
    return `New requests available ${new Date(usage.next_available_at).toLocaleString()}.`;
  return `${usage!.remaining} of ${limit} new requests remaining`;
}
