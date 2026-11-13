import type { ReactNode } from "react";
import type { Download, MediaRequest } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { downloadDetails, downloadStatus } from "@foxytail/features";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";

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
  const paused = download.status === "Paused";
  const percentage =
    !history && download.percentage != null ? Math.floor(download.percentage) : null;
  const meta = [downloadStatus(download), ...downloadDetails(download)].join(" · ");
  return (
    <li className="download-row" data-status={download.status.toLowerCase()}>
      <DiscoverImageView api={api} file={request?.poster} size="w185" className="download-poster" />
      <div className="download-main">
        <div className="download-heading">
          <h3>{download.title}</h3>
          {percentage != null && percentage > 0 && (
            <span className="download-percent">{percentage}%</span>
          )}
        </div>
        {!history && (
          <progress
            aria-label={`${download.title} download progress`}
            value={download.percentage ?? 0}
            max={100}
          />
        )}
        <span className="download-status">{meta}</span>
        {download.error && <p className="download-error">{download.error}</p>}
      </div>
      <div className="download-actions">
        {children}
        {history ? (
          download.status === "Failed" && (
            <button
              className="icon-button"
              aria-label="Retry download"
              title="Retry download"
              disabled={busy}
              onClick={() => onAction("retry")}
            >
              <Icon name="replay" />
            </button>
          )
        ) : (
          <>
            <button
              className="icon-button"
              aria-label={paused ? "Resume download" : "Pause download"}
              title={paused ? "Resume download" : "Pause download"}
              disabled={busy}
              onClick={() => onAction(paused ? "resume" : "pause")}
            >
              <Icon name={paused ? "play" : "pause"} />
            </button>
            <button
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
    </li>
  );
}
