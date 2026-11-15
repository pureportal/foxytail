import type { DiscoverVersion } from "@foxytail/contracts";
import { extraResolutions, resolutionLabel } from "@foxytail/features";
import { Icon } from "./Icon";
import "./request-versions.css";

export function RequestVersions({
  versions,
  skip,
  disabled,
  request,
}: {
  versions: readonly DiscoverVersion[];
  skip: readonly number[];
  disabled: boolean;
  request: (resolution: number) => void;
}) {
  const extra = extraResolutions(versions).filter((resolution) => !skip.includes(resolution));
  if (!extra.length && !versions.length) return null;
  return (
    <div className="request-versions" role="group" aria-label="Versions">
      {versions.map((version) => (
        <span key={version.resolution} className="request-version">
          {version.held && <Icon name="check" />}
          {version.held
            ? resolutionLabel(version.resolution)
            : `${resolutionLabel(version.resolution)} requested`}
        </span>
      ))}
      {extra.map((resolution) => (
        <button
          key={resolution}
          type="button"
          disabled={disabled}
          onClick={() => request(resolution)}
        >
          Request in {resolutionLabel(resolution)}
        </button>
      ))}
    </div>
  );
}
