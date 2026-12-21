import type { ArtworkKind, ArtworkRef, components } from "@foxytail/contracts";
import {
  ApiError,
  get_artwork_candidates,
  choose_artwork,
  delete_artwork,
  get_artwork_selection,
  type Api,
} from "@foxytail/sdk";

export type ArtworkVariant = "poster" | "backdrop";
export type ArtworkCandidate = components["schemas"]["ArtworkCandidate"];
export type ArtworkCandidates = components["schemas"]["ArtworkCandidates"];
type Selection = components["schemas"]["ArtworkSelection"];
export type ArtworkSource = {
  integrationId: string;
  reference: { entity: string; id: string; locale: string };
};

export const artworkUploadLimit = 16 * 1024 * 1024;

export function artworkGallerySource(selection: Selection | null): ArtworkSource | null {
  for (const provider of selection?.providers ?? []) {
    if (provider.provider !== "tmdb") continue;
    const reference =
      (selection?.mode === "provider" && selection.integrationId === provider.integrationId
        ? selection.reference
        : null) ?? provider.references[0];
    if (reference) return { integrationId: provider.integrationId, reference };
  }
  return null;
}

export function loadArtworkCandidates(
  api: Api,
  kind: ArtworkKind,
  id: string,
  source: ArtworkSource,
) {
  return get_artwork_candidates(
    api,
    { id },
    {
      kind,
      integrationId: source.integrationId,
      entity: source.reference.entity,
      providerId: source.reference.id,
    },
  );
}

export function chooseArtworkImage(
  api: Api,
  kind: ArtworkKind,
  id: string,
  variant: ArtworkVariant,
  source: ArtworkSource,
  file: string,
) {
  return choose_artwork(api, { id }, { ...source, variant, file }, { kind });
}

export function uploadArtworkImage(
  api: Api,
  kind: ArtworkKind,
  id: string,
  variant: ArtworkVariant,
  file: Blob,
) {
  if (!file.type.startsWith("image/") || file.size === 0 || file.size > artworkUploadLimit)
    throw new ApiError("invalid_artwork_image", 400);
  return api.sendBytes<ArtworkRef>(
    `/api/v1/artworks/${encodeURIComponent(id)}/upload?${new URLSearchParams({ kind, variant })}`,
    file,
    undefined,
    "POST",
  );
}

export async function removeArtworkImage(api: Api, kind: ArtworkKind, id: string) {
  await delete_artwork(api, { id, variant: "backdrop" }, { kind });
  return (await get_artwork_selection(api, { id }, { kind })).artwork ?? null;
}

export function candidateLanguages(candidates: readonly ArtworkCandidate[], preferred: string) {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const language = candidate.language ?? "";
    counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(
      (left, right) =>
        Number(right[0] === preferred) - Number(left[0] === preferred) || right[1] - left[1],
    )
    .map(([key]) => key);
}

export function filterCandidates(candidates: readonly ArtworkCandidate[], language: string | null) {
  return language === null
    ? candidates
    : candidates.filter((candidate) => (candidate.language ?? "") === language);
}
