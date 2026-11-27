import { useRef } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import type { ClientTelemetry, Item } from "@foxytail/contracts";

const SILENT_FAILURES = 2;
const UNCHANGED_SECONDS = 0.5;

export type ProgressSnapshot = {
  session: string;
  position: number | null;
  duration: number | null;
  telemetry?: ClientTelemetry;
};

export function usePlaybackProgress({
  api,
  item,
  snapshot,
  onFailure,
  onRecovered,
}: {
  api: Api;
  item: Item;
  snapshot: () => Promise<ProgressSnapshot | null>;
  onFailure: (error: unknown) => void;
  onRecovered: () => void;
}) {
  const revision = useRef(item.revision ?? 0);
  const sequence = useRef({ session: "", value: 0 });
  const saved = useRef<{ session: string; position: number } | null>(null);
  const failures = useRef(0);
  const saving = useRef<Promise<void> | null>(null);

  async function post(state: ProgressSnapshot & { position: number; duration: number }) {
    if (sequence.current.session !== state.session)
      sequence.current = { session: state.session, value: 0 };
    const result = await api.request<{ revision: number }>(
      `/api/v1/playback/sessions/${state.session}/progress`,
      "POST",
      {
        position: state.position,
        duration: state.duration,
        sequence: ++sequence.current.value,
        revision: revision.current,
        telemetry: state.telemetry,
      },
    );
    revision.current = result.revision;
  }

  async function persist(onlyWhenAdvanced: boolean) {
    const state = await snapshot();
    if (
      !state ||
      state.position === null ||
      state.duration === null ||
      !Number.isFinite(state.duration) ||
      state.duration <= 0
    )
      return;
    const previous = saved.current;
    const advanced =
      previous?.session !== state.session ||
      Math.abs(previous.position - state.position) >= UNCHANGED_SECONDS;
    if (onlyWhenAdvanced && !advanced) return;
    const progress = { ...state, position: state.position, duration: state.duration };
    try {
      await post(progress);
    } catch (error) {
      if (!advanced || !(error instanceof ApiError) || error.code !== "stale_revision") throw error;
      revision.current = (await api.request<Item>(`/api/v1/items/${item.id}`)).revision ?? 0;
      await post(progress);
    }
    saved.current = { session: state.session, position: state.position };
  }

  function run(onlyWhenAdvanced: boolean) {
    saving.current ??= persist(onlyWhenAdvanced)
      .then(
        () => {
          if (failures.current > 0) onRecovered();
          failures.current = 0;
        },
        (error: unknown) => {
          failures.current++;
          throw error;
        },
      )
      .finally(() => {
        saving.current = null;
      });
    return saving.current;
  }

  function save() {
    return run(false);
  }

  function saveInBackground() {
    void run(true).catch((error: unknown) => {
      if (failures.current >= SILENT_FAILURES) onFailure(error);
    });
  }

  async function idle() {
    await saving.current?.catch(() => undefined);
  }

  return { save, saveInBackground, idle };
}
