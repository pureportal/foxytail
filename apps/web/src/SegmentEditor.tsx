import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import {
  detectEpisodeSegments,
  loadEpisodeSegments,
  message,
  saveEpisodeSegments,
  segmentFieldLabels,
  type EpisodeSegments,
  type SegmentField,
  type SegmentTimes,
} from "@foxytail/features";
import { ErrorNotice } from "./ErrorNotice";
import { Modal } from "./Modal";
import { SectionSpinner } from "./Spinner";
import { notify } from "./Toasts";
import "./segment-editor.css";

const fields = Object.entries(segmentFieldLabels) as [SegmentField, string][];

export function SegmentEditor({
  api,
  item,
  onClose,
}: {
  api: Api;
  item: Item;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState<EpisodeSegments | null>(null);
  const [times, setTimes] = useState<SegmentTimes | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let current = true;
    loadEpisodeSegments(api, item.id).then(
      (loaded) => {
        if (!current) return;
        setSaved(loaded);
        setTimes(loaded.times);
      },
      (error) => current && setProblem(message(error)),
    );
    return () => {
      current = false;
    };
  }, [api, item.id]);
  const finish = (work: () => Promise<void>, done: string) => {
    setBusy(true);
    setProblem("");
    void work().then(
      () => {
        notify(done);
        onClose();
      },
      (error) => {
        setProblem(message(error));
        setBusy(false);
      },
    );
  };
  return (
    <Modal
      title="Intro and credits"
      className="segment-editor-modal"
      steady="compact"
      busy={busy}
      dirty={saved !== null && times !== saved.times}
      onClose={onClose}
    >
      {!saved && !problem && <SectionSpinner label="Loading" />}
      {saved && times && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            finish(() => saveEpisodeSegments(api, saved.fileId, times), "Intro and credits saved");
          }}
        >
          <div className="segment-editor-times">
            {fields.map(([field, label]) => (
              <label key={field}>
                {label}
                <input
                  value={times[field]}
                  placeholder="00:00:00"
                  autoComplete="off"
                  disabled={busy}
                  onChange={(event) => setTimes({ ...times, [field]: event.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="form-actions">
            {saved.corrected && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  finish(
                    () => detectEpisodeSegments(api, saved.fileId),
                    "Detecting intro and credits",
                  )
                }
              >
                Detect automatically
              </button>
            )}
            <button className="primary" disabled={busy || times === saved.times}>
              Save
            </button>
          </div>
        </form>
      )}
      {problem && <ErrorNotice message={problem} />}
    </Modal>
  );
}
