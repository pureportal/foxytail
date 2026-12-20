import type { RequestQuotaUsage } from "@foxytail/contracts";

export function requestQuotaMessage(usage: RequestQuotaUsage | null): string | null {
  const limit = usage?.policy.dailyLimit;
  if (limit == null) return null;
  if (limit === 0) return "New requests are disabled for this profile.";
  if (usage?.remaining === 0 && usage.nextAvailableAt)
    return `New requests available ${new Date(usage.nextAvailableAt).toLocaleString()}.`;
  return `${usage!.remaining} of ${limit} new requests remaining`;
}
