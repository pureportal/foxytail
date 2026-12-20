import type { BalanceDisk } from "@foxytail/contracts";
import {
  displayPath,
  formatBytes,
  libraryKindLabels,
  percentLabel,
  usedShare,
  type LibraryKind,
} from "@foxytail/features";

export function StorageDisks({ disks }: { disks: BalanceDisk[] }) {
  if (!disks.length) return <p className="muted">No library folders are online.</p>;
  return (
    <ul className="storage-disks">
      {disks.map((disk) => {
        const used = usedShare(disk.totalBytes, disk.freeBytes);
        const name = displayPath(disk.mount);
        const target = disk.targetUsed;
        return (
          <li key={disk.mount} className="storage-disk">
            <div className="storage-disk-heading">
              <strong>{name}</strong>
              <span>{percentLabel(used)}</span>
            </div>
            <div
              className="storage-bar"
              role="meter"
              aria-label={`${name} used`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(used * 100)}
            >
              <span style={{ inlineSize: `${used * 100}%` }} />
              {target != null && <i style={{ insetInlineStart: `${target * 100}%` }} />}
            </div>
            <p className="storage-disk-capacity">
              {formatBytes(disk.freeBytes) ?? "0 MB"} free of {formatBytes(disk.totalBytes)}
              {target != null && ` · target ${percentLabel(target)}`}
            </p>
            <ul className="storage-disk-folders">
              {disk.folders.map((folder) => {
                const kind = libraryKindLabels[folder.kind as LibraryKind] ?? folder.kind;
                return (
                  <li key={folder.id} data-excluded={!folder.balanced || undefined}>
                    <strong>{folder.libraryName}</strong>
                    {kind.toLowerCase() !== folder.libraryName.toLowerCase() && <span>{kind}</span>}
                    <code>{displayPath(folder.path)}</code>
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
