import type { BalanceMove, BalancePlan } from "@foxytail/contracts";
import { formatBytes, moveStatus, shortPath } from "@foxytail/features";

const when = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });

export function StorageMoves({ plan, moves }: { plan: BalancePlan | null; moves: BalanceMove[] }) {
  return (
    <div className="storage-moves">
      <div>
        <h3>
          Next
          {plan && plan.count > 0 && (
            <span className="muted">
              {plan.count} {plan.count === 1 ? "title" : "titles"} · {formatBytes(plan.bytes)}
            </span>
          )}
        </h3>
        {plan && plan.count === 0 && <p className="muted">Nothing to move.</p>}
        {plan && plan.moves.length > 0 && (
          <ol className="storage-move-list" aria-label="Next moves">
            {plan.moves.map((move) => (
              <li key={`${move.source}/${move.name}`}>
                <span className="storage-move-name">{move.name}</span>
                <span className="storage-move-route">
                  {shortPath(move.source)} → {shortPath(move.destination)}
                </span>
                <span className="storage-move-size">{formatBytes(move.bytes)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
      {moves.length > 0 && (
        <div>
          <h3>Recent</h3>
          <ol className="storage-move-list" aria-label="Recent moves">
            {moves.map((move) => (
              <li key={move.id} data-state={move.state}>
                <span className="storage-move-name">{move.name}</span>
                <span className="storage-move-route">
                  {shortPath(move.source)} → {shortPath(move.destination)}
                </span>
                <span className="storage-move-size">{formatBytes(move.bytes)}</span>
                <span className="storage-move-state">
                  {moveStatus(move)}
                  <time dateTime={move.updated_at}>{when(move.updated_at)}</time>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
