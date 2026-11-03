import type { StorageBalance } from "@foxytail/contracts";
import {
  activeMove,
  formatBytes,
  moveStatus,
  percentLabel,
  runOutcome,
  runTotals,
  shortPath,
} from "@foxytail/features";

const when = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export function StorageStatus({ balance, running }: { balance: StorageBalance; running: boolean }) {
  const move = activeMove(balance);
  const totals = balance.run ? runTotals(balance.run) : null;
  if (running) {
    return (
      <div className="storage-status" role="status" data-running>
        {move ? (
          <>
            <p>
              <strong>{move.name}</strong>
              <span>
                {moveStatus(move)} · {percentLabel(move.progress)}
              </span>
            </p>
            <progress max={1} value={move.progress} aria-label={`${move.name} progress`} />
            <p className="muted">
              {formatBytes(move.bytes)} · {shortPath(move.source)} → {shortPath(move.destination)}
            </p>
          </>
        ) : (
          <p>
            <strong>Running</strong>
          </p>
        )}
        {totals && <p className="muted">{totals} moved</p>}
      </div>
    );
  }
  const outcome = runOutcome(balance.run);
  if (!outcome && !balance.next_run_at) return null;
  return (
    <div className="storage-status" role="status">
      {outcome && balance.run?.finished_at && (
        <p>
          <strong>{outcome}</strong>
          <span className="muted">
            {[totals, when(balance.run.finished_at)].filter(Boolean).join(" · ")}
          </span>
        </p>
      )}
      {balance.next_run_at && <p className="muted">Next run {when(balance.next_run_at)}</p>}
    </div>
  );
}
