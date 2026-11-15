import { ApiError, type Api } from "@foxytail/sdk";
import type { FileTracks, Item, PlaybackSession } from "@foxytail/contracts";
import { preferredTracks, qualityLimit, type QualityOption } from "@foxytail/features";
import { capabilities } from "./playbackCapabilities";
import { waitForPlaybackAsset } from "./playbackAssets";
import { languageCategory, readTitleTracks, type PlayerPreferences } from "./playerPreferences";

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
  titleKey,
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
  titleKey: string;
  position: number;
  known: FileTracks[];
  signal: AbortSignal;
  discard: (session: string) => void;
}): Promise<PreparedSession> {
  const available = known.length
    ? known
    : await client.request<FileTracks[]>(`/api/v1/items/${item.id}/tracks`);
  signal.throwIfAborted();
  const source =
    available.find((candidate) => candidate.file_id === (selection.file_id ?? file?.id)) ??
    available[0];
  const { supported, conversion } = await capabilities(video, source);
  signal.throwIfAborted();
  const remembered = item.protected ? undefined : readTitleTracks(titleKey);
  const languages = preferences.languages[languageCategory(item)];
  const automatic =
    item.kind === "music" || selection.tracks_chosen || !source
      ? {}
      : preferredTracks(source, {
          ...languages,
          ...remembered,
          forcedSubtitles: languages.forcedSubtitles && remembered?.subtitleLanguage !== "",
        });
  const quality = requestedQuality(
    selection,
    item.kind === "music" ? undefined : source,
    preferences,
  );
  const chosenFile = selection.file_id ?? file?.id;
  const fixedFile = chosenFile ?? (Object.keys(automatic).length ? source?.file_id : undefined);
  const active = await client.request<PlaybackSession>("/api/v1/playback/sessions", "POST", {
    item_id: item.id,
    capabilities: quality
      ? {
          ...supported,
          max_width: quality.max_width,
          max_height: quality.max_height,
          max_bitrate: quality.max_bitrate,
        }
      : supported,
    conversion: selection.conversion ?? conversion,
    ...(fixedFile ? { file_id: fixedFile } : {}),
    ...(selection.expected_fingerprint || file
      ? { expected_fingerprint: selection.expected_fingerprint ?? file?.fingerprint }
      : {}),
    ...automatic,
    ...(selection.video_track != null ? { video_track: selection.video_track } : {}),
    ...(selection.audio_track != null ? { audio_track: selection.audio_track } : {}),
    ...(selection.subtitle_track != null ? { subtitle_track: selection.subtitle_track } : {}),
    ...(selection.subtitle_file_id ? { subtitle_file_id: selection.subtitle_file_id } : {}),
    ...(position > 0 ? { start_position: position } : {}),
  });
  try {
    if (
      available.find((candidate) => candidate.file_id === active.file_id)?.fingerprint !==
      active.source_fingerprint
    )
      throw new ApiError("source_changed", 409);
    signal.throwIfAborted();
    if (active.plan.delivery === "hls-fmp4") await waitForPlaybackAsset(active.media_url, signal);
    return { active, available };
  } catch (error) {
    discard(active.session_id);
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
