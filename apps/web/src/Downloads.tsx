import { Icon } from "./Icon";
import { ImportReview } from "./ImportReview";
import { useConfirm } from "./Confirmation";
import { PageSpinner } from "./Spinner";
import { ActionDialog } from "./ActionDialog";
import { DownloadRow, SubmissionRow } from "./DownloadRow";
import { DownloaderStatus } from "./DownloaderStatus";
import { DownloadSpace } from "./DownloadSpace";
import "./downloads.css";
import {
  downloadSpeed,
  downloadsRemaining,
  holdsKind,
  type DiscoverTarget,
} from "@foxytail/features";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  allPages,
  reconnect_download_client,
  get_downloader_settings,
  control_download,
  get_download_queue,
  list_requests,
  list_libraries,
  cancel_release_submission,
  cancel_request,
  retry_request,
  type Api,
} from "@foxytail/sdk";
import type {
  Download,
  DownloadQueue,
  MediaRequest,
  Library,
  components,
} from "@foxytail/contracts";
import { TabIndicator } from "./TabIndicator";

type Settings = components["schemas"]["DownloaderSettings"];

export function Downloads({
  api,
  run,
  configure,
  openDiscovered,
  onError,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  configure: () => void;
  openDiscovered: (target: DiscoverTarget) => void;
  onError: (error: unknown) => void;
}) {
  const confirm = useConfirm();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [wanted, setWanted] = useState("");
  const [downloads, setDownloads] = useState<DownloadQueue>({
    queue: [],
    history: [],
    submissions: [],
  });
  const [loading, setLoading] = useState(true);
  const [polled, setPolled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const generation = useRef(0);
  const changing = useRef(false);
  const configured = settings != null && settings.state !== "unconfigured";
  const approved = requests.filter((request) => request.status === "monitoring");
  const effectiveWanted = approved.some((request) => request.id === wanted)
    ? wanted
    : (approved[0]?.id ?? "");

  useEffect(() => {
    let active = true;
    void run(async () => {
      try {
        const [settings, requests, libraries] = await Promise.all([
          get_downloader_settings(api),
          allPages((query) => list_requests(api, query)),
          allPages((query) => list_libraries(api, query)),
        ]);
        if (!active) return;
        setSettings(settings);
        setRequests(requests);
        setLibraries(libraries);
        setWanted(requests.find((request) => request.status === "monitoring")?.id ?? "");
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
      generation.current++;
    };
  }, [api, run]);

  const refresh = useCallback(async () => {
    const current = generation.current;
    const [downloads, requests, settings] = await Promise.all([
      get_download_queue(api),
      allPages((query) => list_requests(api, query)),
      get_downloader_settings(api),
    ]);
    if (current !== generation.current) return;
    setDownloads(downloads);
    setRequests(requests);
    setSettings(settings);
  }, [api]);

  useEffect(() => {
    generation.current++;
    setDownloads({ queue: [], history: [], submissions: [] });
    let polling = false;
    const poll = () => {
      if (polling || changing.current) return;
      polling = true;
      void refresh()
        .catch(onError)
        .finally(() => {
          polling = false;
          setPolled(true);
        });
    };
    poll();
    const timer = setInterval(poll, 5000);
    return () => {
      clearInterval(timer);
      generation.current++;
    };
  }, [refresh, onError]);

  const change = (work: () => Promise<void>) => {
    if (changing.current) return;
    changing.current = true;
    setBusy(true);
    void run(async () => {
      try {
        await work();
        await refresh();
      } finally {
        changing.current = false;
        setBusy(false);
      }
    });
  };

  const action = (download: Download, action: string) => {
    void (async () => {
      if (
        action === "cancel" &&
        !(await confirm(
          `${download.title} will be removed from the download queue and its files deleted.`,
          "Cancel download",
        ))
      )
        return;
      change(async () => {
        await control_download(api, { action, downloadId: download.downloadId });
      });
    })();
  };

  const rows = (entries: Download[], history: boolean) =>
    entries.map((download) => {
      const request = requests.find((request) => request.id === download.requestId);
      return (
        <DownloadRow
          key={download.downloadId}
          api={api}
          download={download}
          request={request}
          history={history}
          busy={busy}
          openDiscovered={openDiscovered}
          onAction={(name) => action(download, name)}
        >
          {history && download.status === "Completed" && !download.importState && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                change(async () => {
                  await control_download(api, {
                    action: "import",
                    downloadId: download.downloadId,
                  });
                })
              }
            >
              Import download
            </button>
          )}
          {history && download.importState === "needs_attention" && (
            <ActionDialog label="Review import" steady>
              {() => (
                <ImportReview
                  api={api}
                  download={download.downloadId}
                  libraries={libraries.filter(
                    (library) =>
                      Boolean(request && holdsKind(library, request.kind)) &&
                      (!library.protected || Boolean(request?.protected)),
                  )}
                  run={run}
                  changed={refresh}
                />
              )}
            </ActionDialog>
          )}
        </DownloadRow>
      );
    });

  const entries = history ? downloads.history : downloads.queue;
  const submissions = history ? [] : downloads.submissions;
  const queued = downloads.queue.length + downloads.submissions.length;

  return (
    <section className="downloads-page">
      <div className="page-heading">
        <h1>Downloads</h1>
        <div className="actions">
          {configured && approved.length > 0 && (
            <ActionDialog label="Upload NZB" icon="upload" disabled={busy}>
              {(close) => (
                <form
                  aria-busy={busy}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const data = new FormData(form);
                    const file = data.get("nzb");
                    if (!(file instanceof File)) return;
                    if (file.size > 512 * 1024) {
                      form
                        .querySelector<HTMLInputElement>("[name=nzb]")
                        ?.setCustomValidity("Choose an NZB file smaller than 512 KiB.");
                      form.reportValidity();
                      return;
                    }
                    change(async () => {
                      await control_download(api, {
                        action: "submit",
                        requestId: String(data.get("request")),
                        nzb: await file.text(),
                      });
                      form.reset();
                      close();
                    });
                  }}
                >
                  <label>
                    Request
                    <select
                      name="request"
                      required
                      disabled={busy}
                      value={effectiveWanted}
                      onChange={(event) => setWanted(event.target.value)}
                    >
                      {approved.map((request) => (
                        <option key={request.id} value={request.id}>
                          {request.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    NZB file
                    <input
                      type="file"
                      name="nzb"
                      accept=".nzb,application/x-nzb"
                      required
                      disabled={busy}
                      onChange={(event) => event.currentTarget.setCustomValidity("")}
                    />
                  </label>
                  <button disabled={busy}>Submit NZB</button>
                </form>
              )}
            </ActionDialog>
          )}
          {configured && (
            <button
              className="icon-button"
              aria-label="Refresh downloads"
              disabled={busy}
              onClick={() => void run(refresh)}
            >
              <Icon name="refresh" />
            </button>
          )}
        </div>
      </div>
      {loading || !polled ? (
        <PageSpinner label="Loading downloads" />
      ) : !settings ? (
        <button onClick={() => window.location.reload()}>Reload downloads</button>
      ) : !configured ? (
        <div className="empty-state">
          <Icon name="download" />
          <h2>Downloader not set up</h2>
          <button className="primary button-with-icon" onClick={configure}>
            <Icon name="settings" />
            Set up downloader
          </button>
        </div>
      ) : (
        <>
          <DownloaderStatus
            settings={settings}
            speed={downloadSpeed(downloads.queue)}
            remaining={downloadsRemaining(downloads.queue)}
            busy={busy}
            onConfigure={configure}
            onReconnect={() =>
              change(async () => {
                await reconnect_download_client(api);
              })
            }
          />
          {downloads.space && <DownloadSpace space={downloads.space} />}
          <nav className="view-tabs downloads-tabs" aria-label="Downloads">
            <TabIndicator />
            <button aria-current={!history ? "page" : undefined} onClick={() => setHistory(false)}>
              Queue
              {queued > 0 && <span className="download-count">{queued}</span>}
            </button>
            <button aria-current={history ? "page" : undefined} onClick={() => setHistory(true)}>
              History
            </button>
          </nav>
          {entries.length || submissions.length ? (
            <ul className="download-list">
              {submissions.map((submission) => (
                <SubmissionRow
                  key={submission.acquisitionId}
                  api={api}
                  submission={submission}
                  request={requests.find((request) => request.id === submission.requestId)}
                  busy={busy}
                  openDiscovered={openDiscovered}
                  onCancel={() =>
                    change(async () => {
                      await cancel_release_submission(api, { id: submission.acquisitionId });
                    })
                  }
                  onRequest={(status) =>
                    change(async () => {
                      const parameters = { id: submission.requestId };
                      if (status === "monitoring") await retry_request(api, parameters);
                      else await cancel_request(api, parameters);
                    })
                  }
                />
              ))}
              {rows(entries, history)}
            </ul>
          ) : (
            <div className="empty-state">
              <Icon name={history ? "history" : "download"} />
              <h2>{history ? "No finished downloads yet" : "Nothing downloading"}</h2>
            </div>
          )}
        </>
      )}
    </section>
  );
}
