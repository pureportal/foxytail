import type { ReactNode } from "react";
import type { Download, MediaRequest, components } from "@foxytail/contracts";
import { ApiError, type Api } from "@foxytail/sdk";
import {
  downloadDetails,
  downloadStatus,
  downloadTone,
  message,
  requestScopeLabel,
  submissionStatus,
  type DownloadTone,
} from "@foxytail/features";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon, type IconName } from "./Icon";

const kindIcons: Record<string, IconName> = {
  movie: "movies",
  series: "series",
  anime: "series",
  music: "music",
};

function DownloadFrame({
  api,
  title,
  request,
  tone,
  status,
  children,
}: {
  api: Api;
  title: string;
  request: MediaRequest | undefined;
  tone: DownloadTone;
  status: string;
  children: ReactNode;
}) {
  const detail = request ? (requestScopeLabel(request.scope) ?? request.year) : null;
  return (
    <li className="download-row" data-tone={tone}>
      <span className="download-poster">
        <Icon name={request ? (kindIcons[request.kind] ?? "book") : "download"} />
        <DiscoverImageView api={api} file={request?.poster} size="w185" />
      </span>
      <div className="download-body">
        <div className="download-header">
          <div className="download-title">
            <h3>{title}</h3>
            {detail != null && <span>{detail}</span>}
          </div>
          <span className="download-pill">{status}</span>
        </div>
        {children}
      </div>
    </li>
  );
}

const measurable: readonly DownloadTone[] = ["active", "paused", "waiting", "stale"];

export function DownloadRow({
  api,
  download,
  request,
  history,
  busy,
  onAction,
  children,
}: {
  api: Api;
  download: Download;
  request: MediaRequest | undefined;
  history: boolean;
  busy: boolean;
  onAction: (action: string) => void;
  children?: ReactNode;
}) {
  const tone = downloadTone(download);
  const paused = download.status === "Paused";
  const measured = measurable.includes(tone);
  const percentage = measured ? (download.percentage ?? 0) : null;
  const details = downloadDetails(download).join(" · ");
  return (
    <DownloadFrame
      api={api}
      title={download.title}
      request={request}
      tone={tone}
      status={downloadStatus(download)}
    >
      {!history && (
        <div className="download-progress">
          <progress
            aria-label={`${download.title} download progress`}
            value={percentage ?? undefined}
            max={100}
          />
          {percentage != null && percentage > 0 && <span>{Math.floor(percentage)}%</span>}
        </div>
      )}
      <div className="download-footer">
        {details && <span className="download-details">{details}</span>}
        <div className="download-actions">
          {children}
          {history ? (
            download.status === "Failed" && (
              <button
                type="button"
                className="button-with-icon"
                disabled={busy}
                onClick={() => onAction("retry")}
              >
                <Icon name="replay" />
                Retry
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                className="icon-button"
                aria-label={paused ? "Resume download" : "Pause download"}
                title={paused ? "Resume download" : "Pause download"}
                disabled={busy}
                onClick={() => onAction(paused ? "resume" : "pause")}
              >
                <Icon name={paused ? "play" : "pause"} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Cancel download"
                title="Cancel download"
                disabled={busy}
                onClick={() => onAction("cancel")}
              >
                <Icon name="close" />
              </button>
            </>
          )}
        </div>
      </div>
      {download.error && <p className="download-error">{download.error}</p>}
    </DownloadFrame>
  );
}

type Submission = components["schemas"]["SubmissionStatus"];

const submissionTones: Record<string, DownloadTone> = {
  pending_submission: "waiting",
  needs_attention: "failed",
  missing: "failed",
};

export function SubmissionRow({
  api,
  submission,
  request,
  busy,
  onCancel,
  onRequest,
}: {
  api: Api;
  submission: Submission;
  request: MediaRequest | undefined;
  busy: boolean;
  onCancel: () => void;
  onRequest: (status: "monitoring" | "cancelled") => void;
}) {
  const tone = submissionTones[submission.status] ?? "processing";
  const attention = request?.status === "needs_attention";
  return (
    <DownloadFrame
      api={api}
      title={submission.title}
      request={request}
      tone={tone}
      status={submissionStatus(submission)}
    >
      {submission.error_code && (
        <p className="download-error">{message(new ApiError(submission.error_code, 502))}</p>
      )}
      {(submission.status === "pending_submission" || attention) && (
        <div className="download-footer">
          <div className="download-actions">
            {submission.status === "pending_submission" && (
              <button type="button" disabled={busy} onClick={onCancel}>
                Cancel submission
              </button>
            )}
            {attention && (
              <>
                <button
                  type="button"
                  className="button-with-icon"
                  disabled={busy}
                  onClick={() => onRequest("monitoring")}
                >
                  <Icon name="replay" />
                  Resume request
                </button>
                <button type="button" disabled={busy} onClick={() => onRequest("cancelled")}>
                  Cancel request
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </DownloadFrame>
  );
}
