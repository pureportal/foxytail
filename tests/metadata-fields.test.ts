import assert from "node:assert/strict";
import test from "node:test";
import {
  addListValue,
  metadataChanged,
  metadataDraft,
  metadataFields,
  metadataPatch,
  metadataSourceLabel,
} from "../packages/features/src/metadata-fields.ts";
import {
  artworkGallerySource,
  candidateLanguages,
  filterCandidates,
} from "../packages/features/src/artwork-images.ts";

test("movie fields include editions only for main features", () => {
  assert.deepEqual(
    metadataFields("movie", {}).map((field) => field.key),
    ["year", "edition", "genres", "overview"],
  );
  assert.deepEqual(
    metadataFields("movie", { extra_type: "trailer" }).map((field) => field.key),
    ["year", "genres", "overview"],
  );
  assert.deepEqual(
    metadataFields("music", {}).map((field) => field.key),
    ["artist", "album", "track", "disc", "year"],
  );
});

test("drafts round-trip into metadata without dropping unrelated fields", () => {
  const record = {
    title: "Dune",
    metadata: { year: 2021, genres: "Science Fiction", external_ids: { tmdb: 1 } },
  };
  const fields = metadataFields("movie", record.metadata);
  const draft = metadataDraft(record, fields);
  assert.deepEqual(draft.values, {
    year: "2021",
    edition: "",
    genres: ["Science Fiction"],
    overview: "",
  });
  const edited = {
    ...draft,
    values: { ...draft.values, genres: addListValue(["Science Fiction"], "drama", 40), year: "" },
  };
  assert.ok(metadataChanged(edited, draft));
  assert.deepEqual(metadataPatch(record.metadata, fields, edited), {
    genres: ["Science Fiction", "drama"],
    external_ids: { tmdb: 1 },
  });
  assert.deepEqual(addListValue(["Drama"], " drama ", 40), ["Drama"]);
  assert.deepEqual(addListValue(["A"], "B", 1), ["A"]);
  assert.equal(metadataSourceLabel({ source: "provider", provider: "tmdb" }), "TMDB");
  assert.equal(metadataSourceLabel({ source: "user" }), "Your edits");
  assert.equal(metadataSourceLabel(undefined), null);
});

test("artwork galleries use the matched TMDB title and filter by language", () => {
  const reference = { entity: "movie", id: "438631", locale: "en" };
  const selection = {
    mode: "local",
    integration_id: null,
    reference: null,
    providers: [
      {
        integration_id: "anilist",
        name: "AniList",
        provider: "anilist",
        entities: [],
        references: [],
      },
      {
        integration_id: "tmdb",
        name: "TMDB",
        provider: "tmdb",
        entities: ["movie"],
        references: [reference],
      },
    ],
    artwork: null,
    scan: null,
    pending: null,
  } as const;
  assert.deepEqual(artworkGallerySource(selection as never), { integration_id: "tmdb", reference });
  assert.equal(
    artworkGallerySource({ ...selection, providers: [selection.providers[0]] } as never),
    null,
  );
  const candidates = [
    { file: "a.jpg", width: 1, height: 1, language: "en", rating: 5 },
    { file: "b.jpg", width: 1, height: 1, language: null, rating: 4 },
    { file: "c.jpg", width: 1, height: 1, language: "en", rating: 3 },
  ];
  assert.deepEqual(candidateLanguages(candidates, "de"), ["en", ""]);
  assert.deepEqual(candidateLanguages(candidates, ""), ["", "en"]);
  assert.deepEqual(
    filterCandidates(candidates, "").map((candidate) => candidate.file),
    ["b.jpg"],
  );
  assert.equal(filterCandidates(candidates, null).length, 3);
});
