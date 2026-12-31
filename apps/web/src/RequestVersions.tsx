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
  const held = versions.filter((version) => version.held);
  const open = [
    ...versions.filter((version) => !version.held),
    ...extraResolutions(versions)
      .filter((resolution) => !skip.includes(resolution))
      .map((resolution) => ({ resolution, held: null })),
  ].sort((a, b) => b.resolution - a.resolution);
  if (!held.length && !open.length) return null;
  return (
    <div className="request-versions" role="group" aria-label="Versions">
      {held.map(({ resolution }) => (
        <span key={resolution} className="request-version">
          <Icon name="check" />
          {resolutionLabel(resolution)}
        </span>
      ))}
      {open.map(({ resolution, held }) => {
        const requested = held !== null;
        return (
          <span key={resolution} className="stable-slot">
            <button
              type="button"
              data-shown={!requested || undefined}
              disabled={disabled || requested}
              onClick={() => request(resolution)}
            >
              Request in {resolutionLabel(resolution)}
            </button>
            <span className="request-version" data-shown={requested || undefined}>
              {resolutionLabel(resolution)} requested
            </span>
          </span>
        );
      })}
    </div>
  );
}
