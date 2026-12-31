import type { DiscoverItem, PersonTitle } from "@foxytail/contracts";
import { ApiError, get_person, get_person_details, type Api } from "@foxytail/sdk";
import { releaseDateLabel } from "./title-details.ts";

export type PersonProfile = {
  name: string;
  profile: string | null;
  life: string;
  biography: string;
  owned: PersonTitle[];
  others: DiscoverItem[];
  integration: string;
  failure: unknown;
};

const unknownPerson = ["unavailable", "discover_unavailable"];

async function known<T>(lookup: Promise<T>): Promise<T | null> {
  try {
    return await lookup;
  } catch (error) {
    if (error instanceof ApiError && unknownPerson.includes(error.code)) return null;
    throw error;
  }
}

function settled<T>(result: PromiseSettledResult<T | null>) {
  return result.status === "fulfilled" ? result.value : null;
}

export function personLife({
  birthday,
  deathday,
  birthplace,
}: {
  birthday?: string | null;
  deathday?: string | null;
  birthplace?: string | null;
}) {
  const dates = [birthday, deathday].map((date) => releaseDateLabel(date)).filter(Boolean);
  return [dates.join(" – "), birthplace].filter(Boolean).join(" · ");
}

export async function loadPerson(
  api: Api,
  name: string,
  { child }: { child: boolean },
): Promise<PersonProfile> {
  const lookups = await Promise.allSettled([
    known(get_person(api, { name })),
    child ? null : known(get_person_details(api, { name })),
  ]);
  const library = settled(lookups[0]);
  const details = settled(lookups[1]);
  const failed = lookups.find((lookup) => lookup.status === "rejected");
  const missing = library || details ? null : new ApiError("unavailable", 404);
  return {
    name: library?.name ?? details?.name ?? name,
    profile: library?.profile ?? details?.profile ?? null,
    life: details ? personLife(details) : "",
    biography: details?.biography ?? "",
    owned: library?.titles ?? [],
    others: details?.titles.filter((title) => !title.inLibrary) ?? [],
    integration: details?.integrationId ?? "",
    failure: failed?.reason ?? missing,
  };
}
