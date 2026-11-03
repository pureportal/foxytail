import { useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type {
  DecisionTestItem,
  DecisionTestResult,
  MediaRequest,
  ReleasePolicy,
} from "@foxytail/contracts";
import {
  formatBytes,
  message,
  packLabel,
  parseReleaseLines,
  releaseFacts,
  releaseReasons,
  ruleReason,
  scoreLabel,
} from "@foxytail/features";

const hidden = new Set([
  "identity_requires_review",
  "provider_identity_matched",
  "title_year_matched",
  "preferred_format",
  "preferred_language",
  "preferred_group",
  "required_words_matched",
]);

const samples = [
  "Show.Name.S01.1080p.WEB-DL.DDP5.1.H.265-FLUX | 18",
  "Show.Name.S01E03.German.DL.1080p.BluRay.x264-GRP | 3",
  "Show.Name.S01.2160p.UHD.BluRay.TrueHD.Atmos.HEVC.REMUX-FraMeSToR | 120",
].join("\n");

function reasonText(code: string) {
  return ruleReason(code) ?? releaseReasons[code] ?? code.replaceAll("_", " ");
}

function Result({ item, best }: { item: DecisionTestItem; best: boolean }) {
  const { assessment } = item;
  const problems = assessment.reasons.filter((code) => !hidden.has(code));
  const changed =
    item.current_score != null &&
    (item.current_score !== assessment.score || item.current_eligible !== assessment.eligible);
  return (
    <li data-best={best || undefined} data-rejected={!assessment.eligible || undefined}>
      <div className="decision-result-heading">
        <strong className="decision-result-score">
          {assessment.eligible ? assessment.score : "—"}
        </strong>
        <span className="decision-result-title">{item.title}</span>
      </div>
      <div className="decision-result-facts">
        {item.size > 1 && <span>{formatBytes(item.size)}</span>}
        {packLabel(assessment.traits) && <span>{packLabel(assessment.traits)}</span>}
        {releaseFacts(assessment.traits).map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
        {changed && (
          <span className="decision-result-change">
            Was {item.current_eligible ? item.current_score : "rejected"}
          </span>
        )}
      </div>
      {problems.length > 0 && (
        <p className="decision-result-problems">{problems.map(reasonText).join(" · ")}</p>
      )}
      {(assessment.breakdown ?? []).length > 0 && (
        <details>
          <summary>Why this score</summary>
          <ul className="release-score">
            {(assessment.breakdown ?? []).map((line, index) => (
              <li key={`${line.code}:${index}`}>
                <span>{line.label ?? scoreLabel(line.code)}</span>
                <span>{line.points > 0 ? `+${line.points}` : line.points}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export function DecisionTester({ api, policy }: { api: Api; policy: ReleasePolicy }) {
  const [source, setSource] = useState("");
  const [kind, setKind] = useState("series");
  const [text, setText] = useState(samples);
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [result, setResult] = useState<DecisionTestResult | null>(null);
  const [problem, setProblem] = useState("");
  const [testing, setTesting] = useState(false);
  const sequence = useRef(0);
  useEffect(() => {
    let active = true;
    void api
      .request<MediaRequest[]>("/api/v1/requests")
      .then((list) => {
        if (active)
          setRequests(
            list.filter(
              (request) =>
                ["movie", "series", "anime"].includes(request.kind) &&
                request.activity?.last_search,
            ),
          );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);
  const policyKey = JSON.stringify(policy);
  useEffect(() => {
    const releases = parseReleaseLines(text);
    if (!source && !releases.length) {
      setResult(null);
      setProblem("");
      return;
    }
    const attempt = ++sequence.current;
    const timer = setTimeout(() => {
      setTesting(true);
      const chosen = requests.find((request) => request.id === source);
      void api
        .request<DecisionTestResult>("/api/v1/decision-profiles/test", "POST", {
          policy: JSON.parse(policyKey) as ReleasePolicy,
          kind: chosen?.kind ?? kind,
          ...(source ? { request_id: source } : { releases }),
        })
        .then((value) => {
          if (attempt !== sequence.current) return;
          setResult(value);
          setProblem("");
        })
        .catch((error: unknown) => {
          if (attempt !== sequence.current) return;
          setResult(null);
          setProblem(message(error));
        })
        .finally(() => {
          if (attempt === sequence.current) setTesting(false);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [api, kind, policyKey, requests, source, text]);
  const best = result?.items.find((item) => item.assessment.eligible);
  return (
    <section className="decision-tester" aria-label="Test this profile" aria-busy={testing}>
      <h3>Test</h3>
      <label>
        Releases from
        <select value={source} onChange={(event) => setSource(event.target.value)}>
          <option value="">Names I enter</option>
          {requests.map((request) => (
            <option key={request.id} value={request.id}>
              Last search: {request.title}
            </option>
          ))}
        </select>
      </label>
      {!source && (
        <>
          <label>
            Type
            <select value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="movie">Movie</option>
              <option value="series">Series</option>
              <option value="anime">Anime</option>
            </select>
          </label>
          <label>
            Release names
            <textarea
              value={text}
              rows={5}
              spellCheck={false}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <span className="decision-hint">One per line. Add a size with | 12.5</span>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      {result && !result.items.length && <p role="status">No releases in the last search</p>}
      {result && result.items.length > 0 && (
        <ol className="decision-results">
          {result.items.map((item, index) => (
            <Result key={`${item.title}:${index}`} item={item} best={item === best} />
          ))}
        </ol>
      )}
    </section>
  );
}
