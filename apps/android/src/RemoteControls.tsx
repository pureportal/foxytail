import { useEffect, useState } from "react";
import { View } from "react-native";
import type { ReceiverTrack, RemoteCommand, RemoteReceiver } from "@foxytail/contracts";
import { chapterTime, receiverPosition, remoteSkipSeconds } from "@foxytail/features";
import { Choice } from "./Choice";
import { Button, IconButton } from "./controls";
import { Icon, type IconName } from "./Icon";
import { Slider } from "./Slider";
import { Text } from "./ThemedText";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const volumeStep = 5;
const noTrack = "";

function TrackChoice({
  label,
  tracks,
  off = false,
  choose,
}: {
  label: string;
  tracks: ReceiverTrack[];
  off?: boolean;
  choose: (track: string) => void;
}) {
  if (tracks.length < (off ? 1 : 2)) return null;
  return (
    <Choice
      label={label}
      options={[
        ...(off ? [{ id: noTrack, label: "Off" }] : []),
        ...tracks.map((track) => ({ id: track.id, label: track.label })),
      ]}
      value={tracks.find((track) => track.selected)?.id ?? noTrack}
      change={choose}
    />
  );
}

export function RemoteControls({
  receiver,
  readAt,
  send,
  continueHere,
}: {
  receiver: RemoteReceiver;
  readAt: number;
  send: (command: RemoteCommand) => void;
  continueHere: () => void;
}) {
  const palette = usePalette();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { playback } = receiver;
  if (!playback) return null;
  const position = receiverPosition(playback, Math.max(0, now - readAt));
  const duration = playback.duration ?? 0;
  const { back, forward } = remoteSkipSeconds;
  const queued = playback.hasNext || playback.hasPrevious;
  const button = (icon: IconName, label: string, command: RemoteCommand, disabled = false) => (
    <IconButton icon={icon} label={label} disabled={disabled} action={() => send(command)} />
  );
  return (
    <View accessibilityLabel={`Controls for ${receiver.name}`} style={{ gap: 12 }}>
      <View style={{ gap: 2 }}>
        <Text numberOfLines={1} style={[textStyles.section, { color: palette.text }]}>
          {playback.title}
        </Text>
        <Text numberOfLines={1} style={[textStyles.body, { color: palette.muted }]}>
          {playback.subtitle}
        </Text>
      </View>
      <View
        pointerEvents={duration > 0 ? "auto" : "none"}
        accessibilityElementsHidden={duration <= 0}
        importantForAccessibility={duration > 0 ? "auto" : "no-hide-descendants"}
        style={{ opacity: duration > 0 ? 1 : 0 }}
      >
        <View style={{ flexDirection: "row" }}>
          <Slider
            label="Position"
            value={position}
            max={duration}
            step={forward}
            text={chapterTime}
            commit={(value) => send({ type: "seek", position: value })}
          />
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={[textStyles.small, { color: palette.muted }]}>{chapterTime(position)}</Text>
          <Text style={[textStyles.small, { color: palette.muted }]}>{chapterTime(duration)}</Text>
        </View>
      </View>
      <View
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}
      >
        {queued && button("skipBack", "Previous", { type: "previous" }, !playback.hasPrevious)}
        {button("replay", `Back ${-back} seconds`, { type: "skip", seconds: back })}
        <Button
          primary
          icon={playback.paused ? "play" : "pause"}
          label={playback.paused ? "Play" : "Pause"}
          action={() => send({ type: playback.paused ? "resume" : "pause" })}
        />
        {button("forward", `Forward ${forward} seconds`, { type: "skip", seconds: forward })}
        {queued && button("skipForward", "Next", { type: "next" }, !playback.hasNext)}
      </View>
      {playback.volume != null && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Icon name="volume" size={20} color={palette.muted} />
          <Slider
            label="Volume"
            value={playback.volume}
            max={100}
            step={volumeStep}
            text={(value) => `${Math.round(value)}%`}
            commit={(level) => send({ type: "volume", level })}
          />
        </View>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <Button icon="devices" title="Continue on this device" action={continueHere} />
        <Button icon="stop" title="Stop" action={() => send({ type: "stop" })} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <TrackChoice
          label="Audio"
          tracks={playback.audio}
          choose={(track) => send({ type: "audio", track })}
        />
        <TrackChoice
          label="Subtitles"
          tracks={playback.subtitles}
          off
          choose={(track) => send({ type: "subtitles", track: track || null })}
        />
      </View>
    </View>
  );
}
