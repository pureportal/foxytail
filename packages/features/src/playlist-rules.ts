import type { PlaylistCondition, SmartPlaylistRules } from "@foxytail/contracts";

export const playlistRuleFields: { id: PlaylistCondition["field"]; label: string }[] = [
  { id: "title", label: "Title" },
  { id: "artist", label: "Artist" },
  { id: "album", label: "Album" },
  { id: "year", label: "Release year" },
  { id: "library", label: "Library" },
  { id: "favorite", label: "Favorite" },
];

export const playlistCreditRoles = [
  { id: "", label: "Any role" },
  { id: "artist", label: "Artist" },
  { id: "album_artist", label: "Album artist" },
  { id: "composer", label: "Composer" },
  { id: "performer", label: "Performer" },
  { id: "conductor", label: "Conductor" },
  { id: "producer", label: "Producer" },
];

export function playlistCondition(field: PlaylistCondition["field"]): PlaylistCondition {
  switch (field) {
    case "title":
      return { field, contains: "" };
    case "artist":
      return { field, contains: "", role: null };
    case "album":
      return { field, contains: "" };
    case "year":
      return { field, from: null, to: null };
    case "library":
      return { field, id: "" };
    case "favorite":
      return { field };
  }
}

export function newPlaylistRules(): SmartPlaylistRules {
  return { mode: "all", conditions: [playlistCondition("title")] };
}

export function playlistRulesReady(rules: SmartPlaylistRules): boolean {
  return (
    rules.conditions.length >= 1 &&
    rules.conditions.length <= 16 &&
    rules.conditions.every((condition) => {
      switch (condition.field) {
        case "library":
          return Boolean(condition.id);
        case "title":
        case "artist":
        case "album":
          return Boolean(condition.contains.trim());
        case "favorite":
          return true;
        case "year": {
          const values = [condition.from, condition.to].filter((year) => year != null);
          return (
            values.length > 0 &&
            values.every((year) => Number.isInteger(year) && year >= 1 && year <= 9999) &&
            !(condition.from != null && condition.to != null && condition.from > condition.to)
          );
        }
      }
    })
  );
}
