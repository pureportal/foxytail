export const followPlacements = ["below", "above", "right", "left"] as const;
export type FollowPlacement = (typeof followPlacements)[number];

export type PointerFollow = {
  video: boolean;
  subtitles: boolean;
  videoWidth: number;
  videoOpacity: number;
  textSize: number;
  textOpacity: number;
  backdrop: number;
  placement: FollowPlacement;
  distance: number;
};

export const followRanges = {
  videoWidth: { min: 200, max: 960, step: 20 },
  videoOpacity: { min: 20, max: 100, step: 5 },
  textSize: { min: 14, max: 48, step: 1 },
  textOpacity: { min: 30, max: 100, step: 5 },
  backdrop: { min: 0, max: 90, step: 5 },
  distance: { min: 8, max: 160, step: 4 },
} as const;

export const defaultPointerFollow: PointerFollow = {
  video: false,
  subtitles: false,
  videoWidth: 360,
  videoOpacity: 85,
  textSize: 22,
  textOpacity: 100,
  backdrop: 55,
  placement: "below",
  distance: 28,
};

const pointerFollowKey = "foxytail.player.follow";

export function parsePointerFollow(value: unknown): PointerFollow {
  const result = { ...defaultPointerFollow };
  if (!value || typeof value !== "object") return result;
  const record = value as Record<string, unknown>;
  for (const key of ["video", "subtitles"] as const)
    if (typeof record[key] === "boolean") result[key] = record[key];
  for (const [key, { min, max, step }] of Object.entries(followRanges) as [
    keyof typeof followRanges,
    (typeof followRanges)[keyof typeof followRanges],
  ][]) {
    const saved = record[key];
    if (typeof saved === "number" && saved >= min && saved <= max && (saved - min) % step === 0)
      result[key] = saved;
  }
  if (followPlacements.includes(record.placement as FollowPlacement))
    result.placement = record.placement as FollowPlacement;
  return result;
}

export function readPointerFollow() {
  const saved = localStorage.getItem(pointerFollowKey);
  if (!saved) return { ...defaultPointerFollow };
  try {
    return parsePointerFollow(JSON.parse(saved));
  } catch (error) {
    if (error instanceof SyntaxError) return { ...defaultPointerFollow };
    throw error;
  }
}

export function savePointerFollow(settings: PointerFollow) {
  localStorage.setItem(pointerFollowKey, JSON.stringify(settings));
}

export function followLayout(settings: PointerFollow, aspect: number) {
  const videoHeight = settings.video ? Math.round(settings.videoWidth / aspect) : 0;
  const textHeight = settings.subtitles ? Math.ceil(settings.textSize * 1.35 * 3 + 16) : 0;
  const width = Math.max(
    settings.video ? settings.videoWidth : 0,
    settings.subtitles ? settings.textSize * 26 : 0,
  );
  return {
    width,
    height: videoHeight + textHeight,
    videoHeight,
    placement: settings.placement,
    distance: settings.distance,
  };
}
