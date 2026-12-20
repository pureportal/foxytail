import { ai_autopilot, update_speech_settings, type Api } from "@foxytail/sdk";
import {
  speechDownloadNotice,
  speechEnabled,
  speechRemovalNotice,
  speechStatusLabel,
  type AssistantOverview as Overview,
} from "@foxytail/features";
import type { ReactNode } from "react";
import { useConfirm } from "../Confirmation";
import { Icon, type IconName } from "../Icon";

type Run = (work: () => Promise<void>) => Promise<void>;

function Feature({
  icon,
  name,
  checked,
  change,
  state,
  children,
}: {
  icon: IconName;
  name: string;
  checked: boolean;
  change: (enabled: boolean) => void;
  state?: string;
  children?: ReactNode;
}) {
  return (
    <li className="assistant-feature" data-state={state}>
      <label>
        <span className="assistant-feature-mark">
          <Icon name={icon} />
        </span>
        <span className="assistant-feature-text">
          <span className="assistant-feature-name">{name}</span>
          {children}
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={(event) => change(event.target.checked)}
        />
      </label>
    </li>
  );
}

export function AssistantFeatures({
  api,
  run,
  refresh,
  overview,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  overview: Overview;
}) {
  const confirm = useConfirm();
  const speech = overview.speech;
  const speechLabel = speechStatusLabel(speech);
  const changeSpeech = async (enabled: boolean) => {
    const confirmed = enabled
      ? await confirm(speechDownloadNotice(speech), "Download")
      : await confirm(speechRemovalNotice, "Turn off");
    if (!confirmed) return;
    await run(async () => {
      await update_speech_settings(api, { enabled });
      await refresh();
    });
  };
  return (
    <section className="settings-section assistant-features">
      <div className="assistant-section-header">
        <h2>Features</h2>
      </div>
      <ul className="assistant-feature-list">
        <Feature
          icon="activity"
          name="Autopilot"
          checked={overview.autopilot}
          change={(enabled) =>
            void run(async () => {
              await ai_autopilot(api, { enabled });
              await refresh();
            })
          }
        >
          <span className="assistant-feature-detail">
            Checks imports, picks releases and recovers stuck downloads on its own.
          </span>
        </Feature>
        <Feature
          icon="microphone"
          name="Voice input"
          checked={speechEnabled(speech)}
          change={(enabled) => void changeSpeech(enabled)}
          state={speech.state}
        >
          {speech.state === "downloading" && (
            <progress
              className="assistant-feature-progress"
              max={1}
              value={speech.progress ?? 0}
              aria-label="Speech model download"
            />
          )}
          {speechLabel && (
            <span className="assistant-feature-detail" role="status">
              {speechLabel}
            </span>
          )}
        </Feature>
      </ul>
    </section>
  );
}
