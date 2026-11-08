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
        const used = usedShare(disk.total_bytes, disk.free_bytes);
        const name = displayPath(disk.mount);
        const target = disk.target_used;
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
              {formatBytes(disk.free_bytes) ?? "0 MB"} free of {formatBytes(disk.total_bytes)}
              {target != null && ` · target ${percentLabel(target)}`}
            </p>
            <ul className="storage-disk-folders">
              {disk.folders.map((folder) => {
                const kind = libraryKindLabels[folder.kind as LibraryKind] ?? folder.kind;
                return (
                  <li key={folder.id} data-excluded={!folder.balanced || undefined}>
                    <strong>{folder.library_name}</strong>
                    {kind.toLowerCase() !== folder.library_name.toLowerCase() && (
                      <span>{kind}</span>
                    )}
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
