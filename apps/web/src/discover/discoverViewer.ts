import type { Identity } from "@foxytail/contracts";
import { languageTag, type DiscoverViewer } from "@foxytail/features";
import { rememberedRequestAudio } from "./discoverMemory";

export function discoverViewer(identity: Identity): DiscoverViewer {
  return {
    admin: identity.admin,
    locales: navigator.languages.map(languageTag),
    audio: rememberedRequestAudio(),
  };
}
