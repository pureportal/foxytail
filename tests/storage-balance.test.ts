import assert from "node:assert/strict";
import { test } from "node:test";
import type { BalanceMove, BalanceSettings, StorageBalance } from "@foxytail/contracts";
import {
  balanceDraft,
  balanceInput,
  balanceableLibraries,
  clockMinutes,
  clockTime,
  moveStatus,
  runOutcome,
  runTotals,
  shortPath,
} from "../packages/features/src/storage-balance.ts";

const settings: BalanceSettings = {
  enabled: true,
  strategy: "percentage",
  tolerancePercent: 5,
  toleranceGib: 100,
  days: [7, 1, 3],
  startMinute: 125,
  durationMinutes: 240,
  timezone: "Europe/Berlin",
  runLimitGib: null,
  revision: 3,
};

test("balancing drafts round-trip schedule, tolerance and limits", () => {
  assert.equal(clockTime(125), "02:05");
  assert.equal(clockMinutes("23:59"), 1439);
  assert.equal(clockMinutes("24:00"), null);
  const draft = balanceDraft(settings, "UTC");
  assert.deepEqual(draft.days, [1, 3, 7]);
  assert.equal(draft.timezone, "Europe/Berlin");
  assert.equal(draft.hours, "4");
  assert.deepEqual(balanceInput(draft, 3), { ...settings, days: [1, 3, 7] });
  assert.equal(
    balanceDraft({ ...settings, revision: 0 }, "America/New_York").timezone,
    "America/New_York",
  );
  assert.equal(balanceInput({ ...draft, days: [] }, 3), null);
  assert.equal(balanceInput({ ...draft, hours: "0.1" }, 3), null);
  assert.equal(balanceInput({ ...draft, tolerancePercent: "51" }, 3), null);
  assert.equal(balanceInput({ ...draft, limitGib: "abc" }, 3), null);
  assert.equal(balanceInput({ ...draft, limitGib: "250", hours: "0.5" }, 3)?.runLimitGib, 250);
  assert.equal(balanceInput({ ...draft, hours: "0.5" }, 3)?.durationMinutes, 30);
});

test("only libraries with one kind spread over several disks can be balanced", () => {
  const folder = (library: string, kind: string, balanced = true) => ({
    id: `${library}-${kind}-${Math.random()}`,
    libraryId: library,
    libraryName: library.toUpperCase(),
    kind,
    path: `/mnt/${library}/${kind}`,
    balanced,
  });
  const disk = (folders: ReturnType<typeof folder>[]) => ({
    mount: "/mnt",
    totalBytes: 100,
    freeBytes: 50,
    targetUsed: null,
    folders,
  });
  const balance: StorageBalance = {
    settings,
    disks: [
      disk([folder("films", "movie"), folder("mixed", "movie", false), folder("solo", "movie")]),
      disk([folder("films", "movie"), folder("mixed", "series", false)]),
    ],
    moves: [],
  };
  assert.deepEqual(balanceableLibraries(balance), [{ id: "films", name: "FILMS", balanced: true }]);
});

test("run and move states read as plain outcomes", () => {
  const move = (state: BalanceMove["state"], errorCode: string | null = null): BalanceMove => ({
    id: "move",
    libraryId: "films",
    name: "Dune (2021)",
    source: "/mnt/hdd1/movies",
    destination: "/mnt/hdd2/movies",
    bytes: 1,
    progress: 0,
    state,
    errorCode,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });
  assert.equal(
    moveStatus(move("failed", "destination_exists")),
    "Already exists at the destination",
  );
  assert.equal(moveStatus(move("failed", "unknown")), "Failed");
  assert.equal(moveStatus(move("cleanup", "cleanup_failed")), "Old copy could not be removed");
  assert.equal(moveStatus(move("done")), "Moved");
  assert.equal(shortPath("\\\\?\\D:\\Media\\Movies"), "Media/Movies");
  const run = {
    startedAt: "2026-01-01T02:00:00Z",
    finishedAt: "2026-01-01T03:00:00Z",
    outcome: "limit_reached" as const,
    movedBytes: 120_000_000_000,
    moves: 3,
  };
  assert.equal(runOutcome(run), "Run limit reached");
  assert.equal(runTotals(run), "3 titles · 120 GB");
  assert.equal(runTotals({ ...run, moves: 0 }), null);
});
