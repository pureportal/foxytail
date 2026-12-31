import type { Library } from "@foxytail/contracts";
import { scan_library, type Api } from "@foxytail/sdk";

export function librarySections(libraries: Library[], library: Library) {
  return [library, ...libraries.filter((entry) => entry.parentId === library.id)];
}

export function libraryItemsLabel(sections: Library[]) {
  const count = sections.reduce((total, section) => total + section.count, 0);
  return `${count.toLocaleString()} ${count === 1 ? "item" : "items"}`;
}

export async function startLibraryScan(api: Api, libraries: Library[], library: Library) {
  for (const section of librarySections(libraries, library))
    await scan_library(api, { id: section.id });
}
