import { useEffect, useState, type ReactNode } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Icon } from "./Icon";
import { SectionSpinner, Spinner } from "./Spinner";
import { ViewerAvatar } from "./ViewerAvatar";
import "./who-is-watching.css";

type Viewer = components["schemas"]["Viewer"];

export function ViewerChoices({
  api,
  initial,
  submitLabel,
  busyLabel,
  allowEmpty,
  hint,
  empty,
  ordered = false,
  onChosen,
}: {
  api: Api;
  initial: string[];
  submitLabel: string;
  busyLabel: string;
  allowEmpty: boolean;
  hint?: string;
  ordered?: boolean;
  empty?: ReactNode;
  onChosen: (identity: Identity) => void;
}) {
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [selected, setSelected] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.viewers().then(
      (found) => active && setViewers(found),
      (error: unknown) => active && setError(message(error)),
    );
    return () => {
      active = false;
    };
  }, [api]);
  const unchanged =
    selected.length === initial.length && selected.every((id) => initial.includes(id));
  if (!viewers) return error ? <p role="alert">{error}</p> : <SectionSpinner label="Loading" />;
  if (!viewers.length && empty) return empty;
  return (
    <form
      className="viewer-choices"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        api.chooseViewers(selected).then(onChosen, (error: unknown) => {
          setError(message(error));
          setBusy(false);
        });
      }}
    >
      {hint && <p className="viewer-hint">{hint}</p>}
      <ul className="viewer-grid">
        {viewers.map((viewer) => {
          const chosen = selected.includes(viewer.id);
          return (
            <li key={viewer.id}>
              <button
                type="button"
                className="viewer-tile"
                aria-pressed={chosen}
                disabled={busy}
                onClick={() =>
                  setSelected((current) =>
                    chosen ? current.filter((id) => id !== viewer.id) : [...current, viewer.id],
                  )
                }
              >
                <span className="viewer-portrait">
                  <ViewerAvatar name={viewer.name} avatar={viewer.avatar} />
                  {chosen && (
                    <span className="viewer-check" aria-hidden="true">
                      {ordered ? selected.indexOf(viewer.id) + 1 : <Icon name="check" />}
                    </span>
                  )}
                </span>
                <span className="viewer-name">{viewer.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary"
        disabled={busy || unchanged || (!allowEmpty && selected.length === 0)}
      >
        {busy ? <Spinner label={busyLabel} /> : submitLabel}
      </button>
    </form>
  );
}

export function WhoIsWatching({
  api,
  onChosen,
}: {
  api: Api;
  onChosen: (identity: Identity) => void;
}) {
  return (
    <main id="main-content" className="connection-page who-is-watching" tabIndex={-1}>
      <section className="connection-card">
        <h1>Who's watching?</h1>
        <ViewerChoices
          api={api}
          initial={[]}
          submitLabel="Start"
          busyLabel="Starting"
          allowEmpty={false}
          ordered
          onChosen={onChosen}
        />
      </section>
    </main>
  );
}
