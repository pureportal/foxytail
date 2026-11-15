import {
  isVideoKind,
  musicFormats,
  resolutionLabel,
  versionResolutions,
  type ReleaseSearchDraft,
} from "@foxytail/features";

export function ReleaseFilters({
  value,
  change,
  disabled,
  kind,
}: {
  value: ReleaseSearchDraft;
  change: (value: ReleaseSearchDraft) => void;
  disabled: boolean;
  kind: string;
}) {
  if (isVideoKind(kind))
    return (
      <label>
        Resolution
        <select
          value={value.resolution}
          disabled={disabled}
          onChange={(event) => change({ ...value, resolution: event.target.value })}
        >
          <option value="">As wanted</option>
          {versionResolutions.map((resolution) => (
            <option key={resolution} value={resolution}>
              {resolutionLabel(resolution)}
            </option>
          ))}
        </select>
      </label>
    );
  if (kind !== "music") return null;
  return (
    <label>
      Format
      <select
        value={value.format}
        disabled={disabled}
        onChange={(event) =>
          change({
            ...value,
            format: musicFormats.find((format) => format.id === event.target.value)!.id,
          })
        }
      >
        {musicFormats.map((format) => (
          <option key={format.id} value={format.id}>
            {format.label}
          </option>
        ))}
      </select>
    </label>
  );
}
