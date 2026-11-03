import { qualityTierLabels, releaseFormats, type ReleasePolicyDraft } from "@foxytail/features";
export function ReleaseFilters({
  value,
  change,
  disabled,
  kind,
}: {
  value: ReleasePolicyDraft;
  change: (value: ReleasePolicyDraft) => void;
  disabled: boolean;
  kind: string;
}) {
  return (
    <>
      {kind !== "music" && (
        <label>
          Quality
          <select
            value={value.tier}
            disabled={disabled}
            onChange={(event) =>
              change({ ...value, tier: event.target.value as ReleasePolicyDraft["tier"] })
            }
          >
            {Object.entries(qualityTierLabels).map(([tier, label]) => (
              <option key={tier} value={tier}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind !== "music" && (
        <label>
          Target resolution
          <select
            value={value.targetResolution}
            disabled={disabled}
            onChange={(event) => change({ ...value, targetResolution: event.target.value })}
          >
            <option value="">Any</option>
            <option value="2160">4K</option>
            <option value="1080">1080p</option>
            <option value="720">720p</option>
          </select>
        </label>
      )}
      <label>
        Format
        <select
          value={value.format}
          disabled={disabled}
          onChange={(event) =>
            change({
              ...value,
              format: releaseFormats.find((format) => format.id === event.target.value)!.id,
            })
          }
        >
          {releaseFormats
            .filter(
              (format) =>
                format.id === "any" ||
                (kind === "music"
                  ? format.id === "flac" || format.id === "mp3"
                  : format.id.startsWith("video")),
            )
            .map((format) => (
              <option key={format.id} value={format.id}>
                {format.label}
              </option>
            ))}
        </select>
      </label>
      <details>
        <summary>Preferences</summary>
        {(
          [
            ["minSize", "Minimum size (MiB)"],
            ["maxSize", "Maximum size (MiB)"],
            ["language", "Language"],
            ["required", "Required words"],
            ["excluded", "Excluded words"],
            ["groups", "Preferred groups"],
          ] as const
        ).map(([field, label]) => (
          <label key={field}>
            {label}
            <input
              value={value[field]}
              disabled={disabled}
              maxLength={field === "language" ? 80 : 2000}
              inputMode={field === "minSize" || field === "maxSize" ? "decimal" : undefined}
              onChange={(event) => change({ ...value, [field]: event.target.value })}
            />
          </label>
        ))}
        <p>Separate words or groups with commas.</p>
      </details>
    </>
  );
}
