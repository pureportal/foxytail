import { useMemo, useState } from "react";
import type { ReleaseCandidate } from "@foxytail/contracts";
import {
  formatBytes,
  packLabel,
  releaseFacts,
  releaseReasons,
  scoreLabel,
  upgradeGains,
} from "@foxytail/features";

const hidden = new Set([
  "identity_requires_review",
  "provider_identity_matched",
  "title_year_matched",
  "title_author_matched",
  "title_matched",
  "preferred_book_format",
  "preferred_format",
  "preferred_language",
  "preferred_group",
]);

function reasonText(code: string) {
  return releaseReasons[code] ?? code.replaceAll("_", " ");
}

function signed(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

export function ReleaseCandidates({
  candidates,
  busy,
  select,
}: {
  candidates: ReleaseCandidate[];
  busy: boolean;
  select: (candidate: ReleaseCandidate) => void;
}) {
  const [filter, setFilter] = useState<string | null>(null);
  const ranked = useMemo(
    () =>
      [...candidates].sort(
        (a, b) =>
          Number(b.assessment.eligible) - Number(a.assessment.eligible) ||
          b.assessment.score - a.assessment.score,
      ),
    [candidates],
  );
  const best = ranked.find((candidate) => candidate.assessment.eligible);
  const summary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const candidate of ranked) {
      if (candidate.assessment.eligible) continue;
      for (const code of candidate.assessment.reasons) {
        if (!hidden.has(code)) counts.set(code, (counts.get(code) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [ranked]);
  const eligible = ranked.filter((candidate) => candidate.assessment.eligible).length;
  const activeFilter = summary.some(([code]) => code === filter) ? filter : null;
  const visible = activeFilter
    ? ranked.filter((candidate) => candidate.assessment.reasons.includes(activeFilter))
    : ranked;
  return (
    <>
      {summary.length > 0 && (
        <div className="release-summary" role="group" aria-label="Filter by reason">
          <button type="button" aria-pressed={!activeFilter} onClick={() => setFilter(null)}>
            {eligible} usable
          </button>
          {summary.map(([code, count]) => (
            <button
              key={code}
              type="button"
              aria-pressed={activeFilter === code}
              onClick={() => setFilter(activeFilter === code ? null : code)}
            >
              {count} {reasonText(code).toLowerCase()}
            </button>
          ))}
        </div>
      )}
      <ul className="release-candidates">
        {visible.map((candidate) => {
          const problems = candidate.assessment.reasons.filter((code) => !hidden.has(code));
          const pack = packLabel(candidate.assessment.traits);
          const coverage = candidate.assessment.coverage;
          const upgrade = candidate.assessment.upgrade;
          return (
            <li
              key={candidate.id}
              data-rejected={!candidate.assessment.eligible || undefined}
              data-best={candidate === best || undefined}
            >
              <div className="release-candidate-heading">
                <strong className="release-candidate-score">
                  {candidate.assessment.eligible ? candidate.assessment.score : "—"}
                </strong>
                <h4>{candidate.release.title}</h4>
                <button
                  type="button"
                  className={candidate === best ? "primary" : undefined}
                  disabled={!candidate.assessment.eligible || busy}
                  onClick={() => select(candidate)}
                >
                  Select release
                </button>
              </div>
              <div className="release-candidate-metadata">
                {pack && (
                  <span className="release-candidate-pack">
                    {pack}
                    {coverage ? ` · ${coverage.missing} of ${coverage.episodes} missing` : ""}
                  </span>
                )}
                {upgrade?.gain && (
                  <span className="release-candidate-upgrade">{upgradeGains[upgrade.gain]}</span>
                )}
                <span>{formatBytes(candidate.release.size)}</span>
                {releaseFacts(candidate.assessment.traits).map((fact) => (
                  <span key={fact}>{fact}</span>
                ))}
                {!candidate.assessment.traits?.languages.length && candidate.release.language && (
                  <span>{candidate.release.language}</span>
                )}
              </div>
              {!candidate.assessment.eligible && problems.length > 0 && (
                <p className="release-candidate-rejected">{problems.map(reasonText).join(" · ")}</p>
              )}
              {candidate.assessment.eligible &&
                candidate.assessment.review_required &&
                problems.length > 0 && (
                  <p className="release-candidate-review">{problems.map(reasonText).join(" · ")}</p>
                )}
              {(candidate.assessment.breakdown ?? []).length > 0 && (
                <details>
                  <summary>Why this score</summary>
                  <ul className="release-score">
                    {(candidate.assessment.breakdown ?? []).map((line, index) => (
                      <li key={`${line.code}:${index}`}>
                        <span>{line.label ?? scoreLabel(line.code)}</span>
                        <span>{signed(line.points)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {upgrade && (upgrade.changes.length > 0 || upgrade.bitrate_percent != null) && (
                <details>
                  <summary>Compared with your copy</summary>
                  <ul className="release-score">
                    {upgrade.changes.map((line) => (
                      <li key={line.code}>
                        <span>{scoreLabel(line.code)}</span>
                        <span>{signed(line.points)}</span>
                      </li>
                    ))}
                    {upgrade.bitrate_percent != null && (
                      <li>
                        <span>Bitrate</span>
                        <span>{upgrade.bitrate_percent}%</span>
                      </li>
                    )}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
