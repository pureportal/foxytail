import { Icon } from "./Icon";
import { ImportReview } from "./ImportReview";
import { useConfirm } from "./Confirmation";
import { PageSpinner } from "./Spinner";
import { ActionDialog } from "./ActionDialog";
import { DownloadRow, SubmissionRow } from "./DownloadRow";
import { DownloaderStatus } from "./DownloaderStatus";
import { DownloadSpace } from "./DownloadSpace";
import "./downloads.css";
import { downloadSpeed, downloadsRemaining, holdsKind } from "@foxytail/features";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  downloader_reconnect,
  downloader_settings,
  downloads_action,
  downloads_list,
  requests_list,
  catalog_libraries,
  download_submission_cancel,
  requests_transition,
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
  onError,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  configure: () => void;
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
          downloader_settings(api),
          requests_list(api),
          catalog_libraries(api),
        ]);
        if (!active) return;
        setSettings(settings);
        setRequests(requests);
        setLibraries(libraries.filter((library) => library.managed));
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
      downloads_list(api),
      requests_list(api),
      downloader_settings(api),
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
        await downloads_action(api, { action, download_id: download.download_id });
      });
    })();
  };

  const rows = (entries: Download[], history: boolean) =>
    entries.map((download) => {
      const request = requests.find((request) => request.id === download.request_id);
      return (
        <DownloadRow
          key={download.download_id}
          api={api}
          download={download}
          request={request}
          history={history}
          busy={busy}
          onAction={(name) => action(download, name)}
        >
          {history && download.status === "Completed" && !download.import_state && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                change(async () => {
                  await downloads_action(api, {
                    action: "import",
                    download_id: download.download_id,
                  });
                })
              }
            >
              Import download
            </button>
          )}
          {history && download.import_state === "needs_attention" && (
            <ActionDialog label="Review import">
              {() => (
                <ImportReview
                  api={api}
                  download={download.download_id}
                  libraries={libraries.filter(
                    (library) =>
                      library.managed &&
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
                      await downloads_action(api, {
                        action: "submit",
                        request_id: String(data.get("request")),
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
        </div>
      </div>
      {loading ? (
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
                await downloader_reconnect(api);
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
                  key={submission.acquisition_id}
                  api={api}
                  submission={submission}
                  request={requests.find((request) => request.id === submission.request_id)}
                  busy={busy}
                  onCancel={() =>
                    change(async () => {
                      await download_submission_cancel(api, { id: submission.acquisition_id });
                    })
                  }
                  onRequest={(status) =>
                    change(async () => {
                      await requests_transition(api, { id: submission.request_id }, { status });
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
