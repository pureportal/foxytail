import { useMemo, useState } from "react";
import type { ReleaseCandidate } from "@foxytail/contracts";
import {
  formatBytes,
  packLabel,
  rankReleaseCandidates,
  rejectionSummary,
  releaseFacts,
  releaseProblems,
  releaseReasonText,
  releaseSelectable,
  scoreLabel,
  signedPoints,
  upgradeGains,
} from "@foxytail/features";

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
  const ranked = useMemo(() => rankReleaseCandidates(candidates), [candidates]);
  const best = ranked.find((candidate) => candidate.assessment.eligible);
  const summary = useMemo(() => rejectionSummary(ranked), [ranked]);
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
              {count} {releaseReasonText(code).toLowerCase()}
            </button>
          ))}
        </div>
      )}
      <ul className="release-candidates">
        {visible.map((candidate) => {
          const problems = releaseProblems(candidate);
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
                  disabled={!releaseSelectable(candidate) || busy}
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
                <p className="release-candidate-rejected">
                  {problems.map(releaseReasonText).join(" · ")}
                </p>
              )}
              {candidate.assessment.eligible &&
                candidate.assessment.review_required &&
                problems.length > 0 && (
                  <p className="release-candidate-review">
                    {problems.map(releaseReasonText).join(" · ")}
                  </p>
                )}
              {(candidate.assessment.breakdown ?? []).length > 0 && (
                <details>
                  <summary>Why this score</summary>
                  <ul className="release-score">
                    {(candidate.assessment.breakdown ?? []).map((line, index) => (
                      <li key={`${line.code}:${index}`}>
                        <span>{line.label ?? scoreLabel(line.code)}</span>
                        <span>{signedPoints(line.points)}</span>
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
                        <span>{signedPoints(line.points)}</span>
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
