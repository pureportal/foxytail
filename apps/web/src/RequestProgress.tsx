import type { CSSProperties } from "react";
import {
  downloadActivity,
  requestAssistantNote,
  requestProgress,
  requestStages,
  requestTransfer,
} from "@foxytail/features";
import type { MediaRequest } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";

function stepState(index: number, step: number, finished: boolean) {
  if (index < step || finished) return "done";
  return index === step ? "active" : "pending";
}

function Percentage({ value }: { value: number | null }) {
  return value === null ? null : <span className="request-percentage">{Math.round(value)}%</span>;
}

function TransferFacts({ facts }: { facts: string[] }) {
  return facts.length ? (
    <p className="request-transfer">
      {facts.map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
    </p>
  ) : null;
}

export function RequestProgressView({ request }: { request: MediaRequest }) {
  const progress = requestProgress(request);
  const note = requestAssistantNote(request);
  const closed = request.status === "cancelled" || request.status === "rejected";
  const measured = progress.tone === "active" || progress.tone === "paused";
  return (
    <div className="request-progress" data-tone={progress.tone}>
      <div className="request-progress-label">
        <span className="request-status">{progress.label}</span>
        {measured && <Percentage value={progress.percentage} />}
      </div>
      {!closed && (
        <ol className="request-progress-steps">
          {requestStages.map((stage, index) => (
            <li
              key={stage}
              data-state={stepState(index, progress.step, progress.tone === "done")}
              style={
                index === progress.step && measured
                  ? ({ "--step-progress": `${progress.percentage ?? 0}%` } as CSSProperties)
                  : undefined
              }
            >
              {stage}
            </li>
          ))}
        </ol>
      )}
      {!closed && progress.tone !== "done" && (
        <div className="request-progress-note">
          {progress.tone === "active" ? (
            <TransferFacts facts={requestTransfer(request.download)} />
          ) : (
            progress.detail && <p className="request-progress-detail">{progress.detail}</p>
          )}
        </div>
      )}
      {note && (
        <p className="request-assistant-note">
          <Icon name="sparkles" />
          {note}
        </p>
      )}
    </div>
  );
}

export function DownloadActivityBar({
  api,
  requests,
  reveal,
}: {
  api: Api;
  requests: MediaRequest[];
  reveal: (request: MediaRequest) => void;
}) {
  const activity = downloadActivity(requests);
  if (!activity.current.length && !activity.queued && !activity.blocked) return null;
  return (
    <section
      className="download-activity"
      aria-label="Downloads"
      data-blocked={activity.blocked ? true : undefined}
    >
      {activity.current.map(({ request, progress }) => (
        <button
          type="button"
          key={request.id}
          className="download-activity-current"
          data-tone={progress.tone}
          onClick={() => reveal(request)}
        >
          <DiscoverImageView
            api={api}
            file={request.poster}
            size="w185"
            className="download-activity-poster"
          />
          <span className="download-activity-body">
            <span className="download-activity-heading">
              <span className="download-activity-title">{request.title}</span>
              <span className="download-activity-state">
                {progress.label}
                {progress.tone !== "working" && <Percentage value={progress.percentage} />}
              </span>
            </span>
            <span
              className="download-activity-bar"
              style={{ "--step-progress": `${progress.percentage ?? 0}%` } as CSSProperties}
            />
            {progress.tone === "active" && (
              <TransferFacts facts={requestTransfer(request.download)} />
            )}
          </span>
        </button>
      ))}
      {(activity.queued > 0 || activity.blocked) && (
        <div className="download-activity-queue">
          {activity.blocked && (
            <p data-tone="blocked">
              <Icon name="warning" />
              {activity.blocked.label}
              <span className="download-activity-count">{activity.blocked.count}</span>
            </p>
          )}
          {activity.queued > 0 && (
            <p data-tone="queued">
              <Icon name="clock" />
              Waiting in line
              <span className="download-activity-count">{activity.queued}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
