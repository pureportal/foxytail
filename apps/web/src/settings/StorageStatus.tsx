import type { StorageBalance } from "@foxytail/contracts";
import {
  activeMove,
  balanceRunTime,
  formatBytes,
  moveStatus,
  percentLabel,
  runOutcome,
  runTotals,
  shortPath,
} from "@foxytail/features";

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
  if (!outcome && !balance.nextRunAt) return null;
  return (
    <div className="storage-status" role="status">
      {outcome && balance.run?.finishedAt && (
        <p>
          <strong>{outcome}</strong>
          <span className="muted">
            {[totals, balanceRunTime(balance.run.finishedAt)].filter(Boolean).join(" · ")}
          </span>
        </p>
      )}
      {balance.nextRunAt && <p className="muted">Next run {balanceRunTime(balance.nextRunAt)}</p>}
    </div>
  );
}
