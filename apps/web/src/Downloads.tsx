import { isDownloader } from "@foxytail/features";
import { Icon } from "./Icon";
import { ImportReview } from "./ImportReview";
import { useConfirm } from "./Confirmation";
import { Spinner } from "./Spinner";
import { ActionDialog } from "./ActionDialog";
import "./downloads.css";
import { message, downloadStatus, holdsKind, submissionStatus } from "@foxytail/features";
import { DestinationFields } from "./DestinationPicker";
import { DiscoverImageView } from "./DiscoverPoster";
import { ApiError } from "@foxytail/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  integrations_action,
  integrations_list,
  integrations_queue,
  requests_list,
  catalog_libraries,
  download_submission_cancel,
  type Api,
} from "@foxytail/sdk";
import type {
  Download,
  DownloadQueue,
  Integration,
  MediaRequest,
  Library,
} from "@foxytail/contracts";
import { TabIndicator } from "./TabIndicator";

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
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [selected, setSelected] = useState("");
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [wanted, setWanted] = useState("");
  const [downloads, setDownloads] = useState<DownloadQueue>({
    queue: [],
    history: [],
    submissions: [],
  });
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const generation = useRef(0);
  const changing = useRef(false);
  const approved = requests.filter((request) => request.status === "monitoring");
  const effectiveWanted = approved.some((request) => request.id === wanted)
    ? wanted
    : (approved[0]?.id ?? "");

  useEffect(() => {
    let active = true;
    void run(async () => {
      try {
        const [services, requests, libraries] = await Promise.all([
          integrations_list(api),
          requests_list(api),
          catalog_libraries(api),
        ]);
        if (!active) return;
        const enabled = services.filter((service) => service.enabled && isDownloader(service.kind));
        setIntegrations(enabled);
        setRequests(requests);
        setLibraries(libraries.filter((library) => library.managed));
        setWanted(requests.find((request) => request.status === "monitoring")?.id ?? "");
        setSelected(enabled[0]?.id ?? "");
        setLoaded(true);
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
    if (!selected) return;
    const current = generation.current;
    const [downloads, requests] = await Promise.all([
      integrations_queue(api, { id: selected }),
      requests_list(api),
    ]);
    if (current !== generation.current) return;
    setDownloads(downloads);
    setRequests(requests);
  }, [api, selected]);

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
          `${download.title} will be removed from the download queue.`,
          "Cancel download",
        ))
      )
        return;
      change(async () => {
        await integrations_action(api, { id: selected }, { action, nzo_id: download.nzo_id });
      });
    })();
  };

  const rows = (entries: Download[], history: boolean) => (
    <ul className="rows">
      {entries.map((download) => (
        <li key={download.nzo_id} className="download-row">
          <DiscoverImageView
            api={api}
            file={requests.find((request) => request.id === download.request_id)?.poster}
            size="w185"
            className="download-poster"
          />
          <div className="download-main">
            <h3>{download.title}</h3>
            <span className="download-status">
              {downloadStatus(download)}
              {!history && download.percentage != null && download.percentage > 0
                ? ` · ${Math.round(download.percentage)}%`
                : ""}
            </span>
            {download.percentage != null && (
              <progress
                aria-label={`${download.title} download progress`}
                value={download.percentage}
                max={100}
              />
            )}
          </div>
          {history &&
            download.status === "Completed" &&
            !download.import_state &&
            integrations.find((integration) => integration.id === selected)?.can_import && (
              <ActionDialog label="Import download" disabled={busy}>
                {(close) => (
                  <form
                    aria-busy={busy}
                    onSubmit={(event) => {
                      event.preventDefault();
                      const data = new FormData(event.currentTarget);
                      change(async () => {
                        await integrations_action(
                          api,
                          { id: selected },
                          {
                            action: "import",
                            nzo_id: download.nzo_id,
                            library_id: String(data.get("library")),
                            folder_id: String(data.get("folder") ?? "") || null,
                          },
                        );
                        close();
                      });
                    }}
                  >
                    <DestinationFields
                      label="Library"
                      libraryName="library"
                      folderName="folder"
                      disabled={busy}
                      kind={
                        requests.find((request) => request.id === download.request_id)?.kind ?? ""
                      }
                      libraries={libraries.filter((library) => {
                        const request = requests.find(
                          (request) => request.id === download.request_id,
                        );
                        return (
                          request &&
                          holdsKind(library, request.kind) &&
                          library.protected === request.protected
                        );
                      })}
                    />
                    <button className="primary" disabled={busy}>
                      Import download
                    </button>
                  </form>
                )}
              </ActionDialog>
            )}
          {history && download.import_state === "needs_attention" && (
            <ActionDialog label="Review import">
              {() => (
                <ImportReview
                  api={api}
                  integration={selected}
                  nzo={download.nzo_id}
                  libraries={libraries.filter((library) => {
                    const request = requests.find((request) => request.id === download.request_id);
                    return (
                      library.managed &&
                      Boolean(request && holdsKind(library, request.kind)) &&
                      library.protected === request?.protected
                    );
                  })}
                  run={run}
                  changed={refresh}
                />
              )}
            </ActionDialog>
          )}
          {history ? (
            download.status === "Failed" && (
              <button disabled={busy} onClick={() => action(download, "retry")}>
                Retry download
              </button>
            )
          ) : (
            <>
              <button
                disabled={busy}
                onClick={() => action(download, download.status === "Paused" ? "resume" : "pause")}
              >
                {download.status === "Paused" ? "Resume download" : "Pause download"}
              </button>
              <button disabled={busy} onClick={() => action(download, "cancel")}>
                Cancel download
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <section className="downloads-page">
      <div className="page-heading">
        <h1>Downloads</h1>
        {selected && requests.some((request) => request.status === "monitoring") && (
          <ActionDialog label="Upload NZB" icon="plus" disabled={busy}>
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
                    await integrations_action(
                      api,
                      { id: selected },
                      {
                        action: "submit",
                        request_id: String(data.get("request")),
                        nzb: await file.text(),
                        category: String(data.get("category")),
                        library_id: String(data.get("library") ?? "") || null,
                        folder_id: String(data.get("folder") ?? "") || null,
                      },
                    );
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
                    {requests
                      .filter((request) => request.status === "monitoring")
                      .map((request) => (
                        <option key={request.id} value={request.id}>
                          {request.title}
                        </option>
                      ))}
                  </select>
                </label>
                {integrations.find((integration) => integration.id === selected)?.can_import && (
                  <DestinationFields
                    key={effectiveWanted}
                    label="Import library"
                    emptyLabel="Download only"
                    libraryName="library"
                    folderName="folder"
                    disabled={busy}
                    kind={requests.find((request) => request.id === effectiveWanted)?.kind ?? ""}
                    libraries={libraries.filter((library) => {
                      const request = requests.find((request) => request.id === effectiveWanted);
                      return (
                        request &&
                        holdsKind(library, request.kind) &&
                        request.protected === library.protected
                      );
                    })}
                  />
                )}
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
                <label>
                  Category
                  <input
                    name="category"
                    maxLength={100}
                    disabled={busy}
                    placeholder={
                      integrations.find((service) => service.id === selected)?.category ?? undefined
                    }
                  />
                </label>
                <button disabled={busy}>Submit NZB</button>
              </form>
            )}
          </ActionDialog>
        )}
      </div>
      {loading ? (
        <Spinner label="Loading downloads" large />
      ) : !loaded ? (
        <button onClick={() => window.location.reload()}>Reload downloads</button>
      ) : integrations.length === 0 ? (
        <div className="empty-state">
          <Icon name="download" />
          <h2>No download service</h2>
          <button className="primary button-with-icon" onClick={configure}>
            <Icon name="plus" />
            Connect downloader
          </button>
        </div>
      ) : (
        <>
          <div className="download-toolbar">
            {integrations.length > 1 && (
              <label>
                Service
                <select
                  value={selected}
                  disabled={busy}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  {integrations.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <nav className="view-tabs" aria-label="Downloads">
              <TabIndicator />
              <button
                aria-current={!history ? "page" : undefined}
                onClick={() => setHistory(false)}
              >
                Queue
              </button>
              <button aria-current={history ? "page" : undefined} onClick={() => setHistory(true)}>
                History
              </button>
            </nav>
            <button
              className="icon-button"
              aria-label="Refresh downloads"
              disabled={busy}
              onClick={() => void run(refresh)}
            >
              <Icon name="refresh" />
            </button>
          </div>
          {downloads.submissions.length > 0 && (
            <ul className="rows">
              {downloads.submissions.map((submission) => (
                <li key={submission.acquisition_id}>
                  <h3>{submission.title}</h3>
                  <span>{submissionStatus(submission)}</span>
                  {submission.error_code && (
                    <p>{message(new ApiError(submission.error_code, 502))}</p>
                  )}
                  {submission.status === "pending_submission" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        change(async () => {
                          await download_submission_cancel(api, { id: submission.acquisition_id });
                        })
                      }
                    >
                      Cancel submission
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(history ? downloads.history : downloads.queue).length ? (
            rows(history ? downloads.history : downloads.queue, history)
          ) : (
            <div className="empty-state">
              <Icon name="download" />
              <h2>{history ? "No completed downloads" : "Your queue is empty"}</h2>
            </div>
          )}
        </>
      )}
    </section>
  );
}
