import { speech_update, type Api } from "@foxytail/sdk";
import {
  speechDownloadNotice,
  speechEnabled,
  speechRemovalNotice,
  speechStatusLabel,
  type SpeechStatus,
} from "@foxytail/features";
import { useConfirm } from "../Confirmation";

export function VoiceInput({
  api,
  run,
  status,
  refresh,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  status: SpeechStatus;
  refresh: () => Promise<void>;
}) {
  const confirm = useConfirm();
  const label = speechStatusLabel(status);
  const change = async (enabled: boolean) => {
    const confirmed = enabled
      ? await confirm(speechDownloadNotice(status), "Download")
      : await confirm(speechRemovalNotice, "Turn off");
    if (!confirmed) return;
    await run(async () => {
      await speech_update(api, { enabled });
      await refresh();
    });
  };
  return (
    <div className="assistant-voice" data-state={status.state}>
      <label className="switch-field">
        <input
          type="checkbox"
          role="switch"
          checked={speechEnabled(status)}
          onChange={(event) => void change(event.target.checked)}
        />
        Voice input
      </label>
      {label && (
        <span className="integration-state" role="status">
          {label}
        </span>
      )}
    </div>
  );
}
