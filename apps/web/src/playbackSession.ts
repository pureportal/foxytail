import { ApiError, get_item_tracks, start_playback_session, type Api } from "@foxytail/sdk";
import type { FileTracks, Item, PlaybackSession } from "@foxytail/contracts";
import { qualityLimit, type QualityOption } from "@foxytail/features";
import { capabilities } from "./playbackCapabilities";
import { waitForPlaybackAsset } from "./playbackAssets";
import type { PlayerPreferences } from "./playerPreferences";

export type Selection = {
  file_id?: string;
  expected_fingerprint?: string;
  video_track?: number;
  audio_track?: number;
  subtitle_track?: number;
  subtitle_file_id?: string;
  tracks_chosen?: boolean;
  conversion?: "audio" | "video";
  quality?: QualityOption | null;
};

export type PreparedSession = { active: PlaybackSession; available: FileTracks[] };

export function requestedQuality(
  selection: Selection,
  file: FileTracks | undefined,
  preferences: PlayerPreferences,
) {
  if (selection.quality !== undefined) return selection.quality;
  const video = file?.tracks.find((track) => track.kind === "video");
  return qualityLimit(video, preferences.maxQuality);
}

export async function openPlaybackSession({
  client,
  item,
  file,
  selection,
  video,
  preferences,
  position,
  known,
  signal,
  discard,
}: {
  client: Api;
  item: Item;
  file: { id: string; fingerprint: string } | null | undefined;
  selection: Selection;
  video: HTMLMediaElement;
  preferences: PlayerPreferences;
  position: number;
  known: FileTracks[];
  signal: AbortSignal;
  discard: (session: string) => void;
}): Promise<PreparedSession> {
  const available = known.length ? known : (await get_item_tracks(client, { id: item.id })).files;
  signal.throwIfAborted();
  const source =
    available.find((candidate) => candidate.fileId === (selection.file_id ?? file?.id)) ??
    available[0];
  const { supported, conversion } = await capabilities(video, source);
  signal.throwIfAborted();
  const automatic = item.kind !== "music" && !selection.tracks_chosen;
  const quality = requestedQuality(
    selection,
    item.kind === "music" ? undefined : source,
    preferences,
  );
  const fixedFile = selection.file_id ?? file?.id;
  const active = await start_playback_session(client, {
    itemId: item.id,
    capabilities: quality
      ? {
          ...supported,
          maxWidth: quality.maxWidth,
          maxHeight: quality.maxHeight,
          maxBitrate: quality.maxBitrate,
        }
      : supported,
    conversion: selection.conversion ?? conversion,
    ...(fixedFile ? { fileId: fixedFile } : {}),
    ...(selection.expected_fingerprint || file
      ? { expectedFingerprint: selection.expected_fingerprint ?? file?.fingerprint }
      : {}),
    ...(automatic ? { preferredTracks: true } : {}),
    ...(selection.video_track != null ? { videoTrack: selection.video_track } : {}),
    ...(selection.audio_track != null ? { audioTrack: selection.audio_track } : {}),
    ...(selection.subtitle_track != null ? { subtitleTrack: selection.subtitle_track } : {}),
    ...(selection.subtitle_file_id ? { subtitleFileId: selection.subtitle_file_id } : {}),
    ...(position > 0 ? { startPosition: position } : {}),
  });
  try {
    if (
      available.find((candidate) => candidate.fileId === active.fileId)?.fingerprint !==
      active.sourceFingerprint
    )
      throw new ApiError("source_changed", 409);
    signal.throwIfAborted();
    if (active.plan.delivery === "hls-fmp4") await waitForPlaybackAsset(active.mediaUrl, signal);
    return { active, available };
  } catch (error) {
    discard(active.sessionId);
    throw error;
  }
}

export function holdFrame(video: HTMLMediaElement) {
  if (!(video instanceof HTMLVideoElement) || !video.videoWidth || !video.videoHeight) return;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  try {
    video.poster = canvas.toDataURL("image/jpeg", 0.85);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
  }
}
