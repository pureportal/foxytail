import type { Library } from "@foxytail/contracts";
import { holdsAnyKind, holdsKind } from "./library-folders.ts";

export type CatalogImportKind = "movie" | "series";

export function catalogImportLibraries(libraries: readonly Library[], kind: CatalogImportKind) {
  return libraries.filter((library) =>
    kind === "series" ? holdsAnyKind(library, ["series", "anime"]) : holdsKind(library, kind),
  );
}

export function catalogImportKind(library: Library | undefined, kind: CatalogImportKind) {
  return kind === "series" && library && !holdsKind(library, "series") ? "anime" : kind;
}
