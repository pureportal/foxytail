import type { Api } from "@foxytail/sdk";
import type { Library, MigrationPreview, MigrationStatus } from "@foxytail/contracts";
import {
  catalog_migration_preview,
  catalog_migration_start,
  catalog_migration_status,
} from "@foxytail/sdk";
import { displayPath, message, sectionLabels } from "@foxytail/features";
import { useEffect, useState } from "react";
import { Modal } from "../Modal";

function progress(status: MigrationStatus) {
  if (status.state === "done") return `Moved ${status.moved} of ${status.total}.`;
  if (status.state === "failed") return message(status.error_code ?? "library_migration_failed");
  if (status.state === "cataloging") return "Updating the catalog…";
  return `Moving ${status.moved} of ${status.total}…`;
}

export function MigrationDialog({
  api,
  library,
  sources,
  refresh,
  run,
}: {
  api: Api;
  library: Library;
  sources: Library[];
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>(() => sources.map((source) => source.id));
  const [preview, setPreview] = useState<MigrationPreview | null>(null);
  const [status, setStatus] = useState<MigrationStatus | null>(null);
  const running = status !== null && !["done", "failed"].includes(status.state);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      void catalog_migration_status(api, { id: library.id }).then(async (next) => {
        setStatus(next ?? null);
        if (next && ["done", "failed"].includes(next.state)) await refresh();
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [api, library.id, running, refresh]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Move libraries here
      </button>
      {open && (
        <Modal title={`Move into ${library.name}`} onClose={() => setOpen(false)}>
          {status ? (
            <p role="status">{progress(status)}</p>
          ) : (
            <form
              className="migration-form"
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  setPreview(
                    await catalog_migration_preview(api, { id: library.id }, { sources: chosen }),
                  );
                });
              }}
            >
              <fieldset>
                <legend>Libraries</legend>
                {sources.map((source) => (
                  <label key={source.id}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(source.id)}
                      onChange={(event) => {
                        setPreview(null);
                        setChosen(
                          event.target.checked
                            ? [...chosen, source.id]
                            : chosen.filter((id) => id !== source.id),
                        );
                      }}
                    />
                    {source.name}
                  </label>
                ))}
              </fieldset>
              {!preview && (
                <button className="primary" disabled={!chosen.length}>
                  Preview
                </button>
              )}
              {preview && (
                <>
                  <p>
                    {[
                      `${preview.total} titles`,
                      preview.merging ? `${preview.merging} join an existing folder` : null,
                      preview.skipped ? `${preview.skipped} stay where they are` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <ul className="migration-steps">
                    {preview.steps.map((step) => (
                      <li key={step.source} data-skipped={step.skipped ? true : undefined}>
                        <span>{step.name}</span>
                        <span>
                          {step.skipped
                            ? message(step.skipped)
                            : step.section
                              ? sectionLabels[step.section]
                              : displayPath(step.destination ?? "")}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="primary"
                    disabled={preview.total === preview.skipped}
                    onClick={() =>
                      void run(async () => {
                        setStatus(
                          await catalog_migration_start(
                            api,
                            { id: library.id },
                            { sources: chosen },
                          ),
                        );
                      })
                    }
                  >
                    {`Move ${preview.total - preview.skipped} titles`}
                  </button>
                </>
              )}
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
