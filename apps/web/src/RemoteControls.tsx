import { useEffect, useState } from "react";
import type { ReceiverTrack, RemoteCommand, RemoteReceiver } from "@foxytail/contracts";
import { chapterTime, receiverPosition, remoteSkipSeconds } from "@foxytail/features";
import { Icon, type IconName } from "./Icon";

function CommittedRange({
  label,
  value,
  max,
  text,
  onCommit,
}: {
  label: string;
  value: number;
  max: number;
  text: (value: number) => string;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = () => {
    if (draft === null) return;
    onCommit(draft);
    setDraft(null);
  };
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={text(shown)}
      min={0}
      max={max}
      value={shown}
      onChange={(event) => setDraft(Number(event.target.value))}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
    />
  );
}

function TrackSelect({
  label,
  tracks,
  off = false,
  onChoose,
}: {
  label: string;
  tracks: ReceiverTrack[];
  off?: boolean;
  onChoose: (track: string) => void;
}) {
  if (tracks.length < (off ? 1 : 2)) return null;
  return (
    <label>
      {label}
      <select
        value={tracks.find((track) => track.selected)?.id ?? ""}
        onChange={(event) => onChoose(event.target.value)}
      >
        {off && <option value="">Off</option>}
        {tracks.map((track) => (
          <option key={track.id} value={track.id}>
            {track.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function RemoteControls({
  receiver,
  readAt,
  send,
  onContinue,
}: {
  receiver: RemoteReceiver;
  readAt: number;
  send: (command: RemoteCommand) => void;
  onContinue: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { playback } = receiver;
  if (!playback) return null;
  const position = receiverPosition(playback, Math.max(0, now - readAt));
  const { back, forward } = remoteSkipSeconds;
  const queued = playback.hasNext || playback.hasPrevious;
  const button = (icon: IconName, label: string, command: RemoteCommand, disabled = false) => (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      disabled={disabled}
      onClick={() => send(command)}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <section className="remote-controls" aria-label={`Controls for ${receiver.name}`}>
      <div className="remote-title">
        <strong>{playback.title}</strong>
        {playback.subtitle && <span>{playback.subtitle}</span>}
      </div>
      {playback.duration != null && playback.duration > 0 && (
        <div className="remote-timeline">
          <CommittedRange
            label="Position"
            value={position}
            max={playback.duration}
            text={chapterTime}
            onCommit={(value) => send({ type: "seek", position: value })}
          />
          <span>{chapterTime(position)}</span>
          <span>{chapterTime(playback.duration)}</span>
        </div>
      )}
      <div className="remote-buttons">
        {queued && button("skipBack", "Previous", { type: "previous" }, !playback.hasPrevious)}
        {button("replay", `Back ${-back} seconds`, { type: "skip", seconds: back })}
        <button
          type="button"
          className="primary remote-play"
          aria-label={playback.paused ? "Play" : "Pause"}
          onClick={() => send({ type: playback.paused ? "resume" : "pause" })}
        >
          <Icon name={playback.paused ? "play" : "pause"} filled />
        </button>
        {button("forward", `Forward ${forward} seconds`, { type: "skip", seconds: forward })}
        {queued && button("skipForward", "Next", { type: "next" }, !playback.hasNext)}
      </div>
      {playback.volume != null && (
        <div className="remote-volume">
          <Icon name="volume" />
          <CommittedRange
            label="Volume"
            value={playback.volume}
            max={100}
            text={(value) => `${value}%`}
            onCommit={(level) => send({ type: "volume", level })}
          />
        </div>
      )}
      <div className="remote-tracks">
        <TrackSelect
          label="Audio"
          tracks={playback.audio}
          onChoose={(track) => send({ type: "audio", track })}
        />
        <TrackSelect
          label="Subtitles"
          tracks={playback.subtitles}
          off
          onChoose={(track) => send({ type: "subtitles", track: track || null })}
        />
      </div>
      <div className="remote-actions">
        <button type="button" className="button-with-icon" onClick={onContinue}>
          <Icon name="devices" />
          Continue on this device
        </button>
        <button type="button" className="button-with-icon" onClick={() => send({ type: "stop" })}>
          <Icon name="stop" />
          Stop
        </button>
      </div>
    </section>
  );
}
