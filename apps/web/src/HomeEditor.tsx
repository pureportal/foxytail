import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { HomeRow } from "@foxytail/contracts";
import {
  homeRowKey,
  homeRowLabel,
  loadHomeRows,
  message,
  movedHomeRow,
  saveHomeRows,
} from "@foxytail/features";
import { ErrorNotice } from "./ErrorNotice";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { SectionSpinner } from "./Spinner";
import "./home-editor.css";

export function HomeEditor({
  api,
  onClose,
  onSaved,
}: {
  api: Api;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saved, setSaved] = useState<HomeRow[] | null>(null);
  const [rows, setRows] = useState<HomeRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let current = true;
    loadHomeRows(api).then(
      (loaded) => {
        if (!current) return;
        setSaved(loaded);
        setRows(loaded);
      },
      (error) => current && setProblem(message(error)),
    );
    return () => {
      current = false;
    };
  }, [api]);
  async function save() {
    setBusy(true);
    setProblem("");
    try {
      await saveHomeRows(api, rows);
      onSaved();
      onClose();
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Edit Home"
      className="home-editor-modal"
      steady
      busy={busy}
      dirty={saved !== null && rows !== saved}
      onClose={onClose}
    >
      {saved === null && !problem && <SectionSpinner label="Loading" />}
      {saved !== null && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <ol className="home-editor-rows">
            {rows.map((row, index) => {
              const label = homeRowLabel(row);
              return (
                <li key={homeRowKey(row)}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!row.hidden}
                      onChange={(event) =>
                        setRows(
                          rows.map((entry) =>
                            entry === row ? { ...row, hidden: !event.target.checked } : entry,
                          ),
                        )
                      }
                    />
                    <span>{label}</span>
                  </label>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Move ${label} up`}
                    disabled={index === 0}
                    onClick={() => setRows(movedHomeRow(rows, index, index - 1))}
                  >
                    <Icon name="arrowUp" />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Move ${label} down`}
                    disabled={index === rows.length - 1}
                    onClick={() => setRows(movedHomeRow(rows, index, index + 1))}
                  >
                    <Icon name="arrowDown" />
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="form-actions">
            <button className="primary" disabled={busy || rows === saved}>
              Save
            </button>
          </div>
        </form>
      )}
      {problem && <ErrorNotice message={problem} />}
    </Modal>
  );
}
