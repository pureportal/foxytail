import { useState } from "react";
import { Icon } from "./Icon";
import {
  followPlacements,
  followRanges,
  type FollowPlacement,
  type PointerFollow,
} from "./pointerFollow";

const placementNames: Record<FollowPlacement, string> = {
  below: "Below pointer",
  above: "Above pointer",
  right: "Right of pointer",
  left: "Left of pointer",
};

const rangeFields = [
  { key: "videoWidth", name: "Video size", unit: "px", when: "video" },
  { key: "videoOpacity", name: "Video opacity", unit: "%", when: "video" },
  { key: "textSize", name: "Text size", unit: "px", when: "subtitles" },
  { key: "textOpacity", name: "Text opacity", unit: "%", when: "subtitles" },
  { key: "backdrop", name: "Backdrop", unit: "%", when: "subtitles" },
  { key: "distance", name: "Distance", unit: "px", when: null },
] as const;

export function PointerFollowSettings({
  value,
  onChange,
}: {
  value: PointerFollow;
  onChange: (value: PointerFollow) => void;
}) {
  const [adjusting, setAdjusting] = useState(false);
  const following = value.video || value.subtitles;
  return (
    <>
      <label className="player-toggle-row">
        Video follows pointer
        <input
          type="checkbox"
          checked={value.video}
          onChange={(event) => onChange({ ...value, video: event.target.checked })}
        />
      </label>
      <label className="player-toggle-row">
        Subtitles follow pointer
        <input
          type="checkbox"
          checked={value.subtitles}
          onChange={(event) => onChange({ ...value, subtitles: event.target.checked })}
        />
      </label>
      {following && (
        <button
          className="player-text-button player-style-toggle"
          aria-expanded={adjusting}
          onClick={() => setAdjusting(!adjusting)}
        >
          Adjust follower
          <Icon name={adjusting ? "chevronUp" : "chevronDown"} />
        </button>
      )}
      {following && adjusting && (
        <>
          <label>
            Position
            <select
              aria-label="Position"
              value={value.placement}
              onChange={(event) =>
                onChange({ ...value, placement: event.target.value as FollowPlacement })
              }
            >
              {followPlacements.map((placement) => (
                <option key={placement} value={placement}>
                  {placementNames[placement]}
                </option>
              ))}
            </select>
          </label>
          <div className="player-adjustments">
            {rangeFields
              .filter((field) => field.when === null || value[field.when])
              .map((field) => (
                <label key={field.key}>
                  <span>{field.name}</span>
                  <input
                    type="range"
                    {...followRanges[field.key]}
                    value={value[field.key]}
                    onChange={(event) =>
                      onChange({ ...value, [field.key]: Number(event.target.value) })
                    }
                  />
                  <output>
                    {value[field.key]}
                    {field.unit}
                  </output>
                </label>
              ))}
          </div>
        </>
      )}
    </>
  );
}
