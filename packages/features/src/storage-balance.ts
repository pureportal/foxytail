import type {
  BalanceMove,
  BalanceRun,
  BalanceSettings,
  BalanceStrategy,
  StorageBalance,
} from "@foxytail/contracts";
import { displayPath } from "./library-folders.ts";
import { formatBytes } from "./request-progress.ts";

export const weekdays = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const;

export const balanceStrategies: [BalanceStrategy, string][] = [
  ["percentage", "Same percentage used"],
  ["free_space", "Same free space"],
];

export function clockTime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function clockMinutes(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

export function shortPath(path: string) {
  const shown = displayPath(path);
  const parts = shown.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join("/") || shown;
}

export function usedShare(total: number, free: number) {
  return total > 0 ? Math.min(1, Math.max(0, 1 - free / total)) : 0;
}

export function percentLabel(share: number) {
  return `${Math.round(share * 100)}%`;
}

const active = new Set<BalanceMove["state"]>(["copying", "publishing", "cleanup"]);

export function activeMove(balance: StorageBalance) {
  return balance.moves.find((move) => active.has(move.state)) ?? null;
}

export function runActive(balance: StorageBalance) {
  return Boolean(balance.run && !balance.run.finished_at);
}

export function balanceRunning(balance: StorageBalance) {
  return runActive(balance) || activeMove(balance) !== null;
}

export function balanceRunTime(value: string) {
  return new Date(value).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function balanceMoveTime(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

const outcomeLabels: Record<NonNullable<BalanceRun["outcome"]>, string> = {
  balanced: "Balanced",
  window_ended: "Time window ended",
  limit_reached: "Run limit reached",
  stopped: "Stopped",
  failed: "Failed",
};

export function runOutcome(run: BalanceRun | null | undefined) {
  return run?.outcome ? outcomeLabels[run.outcome] : null;
}

export function runTotals(run: BalanceRun) {
  if (!run.moves) return null;
  return `${run.moves} ${run.moves === 1 ? "title" : "titles"} · ${formatBytes(run.moved_bytes)}`;
}

const moveErrors: Record<string, string> = {
  source_changed: "Changed while copying",
  destination_exists: "Already exists at the destination",
  in_use: "In use",
  verification_failed: "Copy did not match the original",
  insufficient_space: "Not enough free space",
  unsupported_entry: "Contains links or special files",
  copy_failed: "Copy failed",
  publish_failed: "Could not switch to the copy",
  database_unavailable: "Database unavailable",
  interrupted: "Interrupted",
  stopped: "Stopped",
};

export function moveStatus(move: BalanceMove) {
  switch (move.state) {
    case "copying":
      return "Copying";
    case "publishing":
      return "Switching over";
    case "cleanup":
      return move.error_code === "cleanup_failed"
        ? "Old copy could not be removed"
        : "Removing old copy";
    case "done":
      return "Moved";
    case "cancelled":
      return "Stopped";
    case "failed":
      return (move.error_code && moveErrors[move.error_code]) || "Failed";
  }
}

export function balanceableLibraries(balance: StorageBalance) {
  const disks = new Map<string, Set<number>>();
  const libraries = new Map<string, { id: string; name: string; balanced: boolean }>();
  balance.disks.forEach((disk, index) => {
    for (const folder of disk.folders) {
      const key = `${folder.library_id}:${folder.kind}`;
      disks.set(key, (disks.get(key) ?? new Set()).add(index));
      libraries.set(folder.library_id, {
        id: folder.library_id,
        name: folder.library_name,
        balanced: folder.balanced,
      });
    }
  });
  const eligible = new Set(
    [...disks].filter(([, used]) => used.size > 1).map(([key]) => key.split(":")[0]),
  );
  return [...libraries.values()].filter((library) => eligible.has(library.id));
}

export type BalanceDraft = {
  enabled: boolean;
  strategy: BalanceStrategy;
  tolerancePercent: string;
  toleranceGib: string;
  days: number[];
  start: string;
  hours: string;
  limitGib: string;
  timezone: string;
};

export function balanceDraft(settings: BalanceSettings, browserTimezone: string): BalanceDraft {
  return {
    enabled: settings.enabled,
    strategy: settings.strategy,
    tolerancePercent: String(settings.tolerance_percent),
    toleranceGib: String(settings.tolerance_gib),
    days: [...settings.days].sort((left, right) => left - right),
    start: clockTime(settings.start_minute),
    hours: String(settings.duration_minutes / 60),
    limitGib: settings.run_limit_gib == null ? "" : String(settings.run_limit_gib),
    timezone: settings.revision === 0 ? browserTimezone : settings.timezone,
  };
}

function whole(value: string, min: number, max: number) {
  const number = Number(value);
  return value.trim() && Number.isInteger(number) && number >= min && number <= max ? number : null;
}

export function balanceInput(draft: BalanceDraft, revision: number): BalanceSettings | null {
  const tolerancePercent = whole(draft.tolerancePercent, 1, 50);
  const toleranceGib = whole(draft.toleranceGib, 1, 100_000);
  const start = clockMinutes(draft.start);
  const hours = Number(draft.hours);
  const duration = Number.isFinite(hours) ? Math.round(hours * 60) : NaN;
  const limit = draft.limitGib.trim() ? whole(draft.limitGib, 1, 1_000_000) : null;
  if (
    tolerancePercent === null ||
    toleranceGib === null ||
    start === null ||
    !(duration >= 15 && duration <= 1440) ||
    !draft.days.length ||
    (draft.limitGib.trim() && limit === null)
  )
    return null;
  return {
    enabled: draft.enabled,
    strategy: draft.strategy,
    tolerance_percent: tolerancePercent,
    tolerance_gib: toleranceGib,
    days: [...draft.days].sort((left, right) => left - right),
    start_minute: start,
    duration_minutes: duration,
    timezone: draft.timezone,
    run_limit_gib: limit,
    revision,
  };
}
