import { useState } from "react";
import type { Library } from "@foxytail/contracts";
import { destinationFolders, folderCapacity, folderName } from "@foxytail/features";

export function DestinationPicker({
  libraries,
  kind,
  library,
  folder,
  onChange,
  label = "Save to",
  libraryName,
  folderName: folderField,
  placeholder,
  emptyLabel,
  disabled = false,
}: {
  libraries: Library[];
  kind: string;
  library: string;
  folder: string;
  onChange: (library: string, folder: string) => void;
  label?: string;
  libraryName?: string;
  folderName?: string;
  placeholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
}) {
  const folders = destinationFolders(
    libraries.find((entry) => entry.id === library),
    kind,
  );
  return (
    <>
      <label>
        {label}
        <select
          name={libraryName}
          value={library}
          required={placeholder !== undefined}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value, "")}
        >
          {placeholder !== undefined && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
          {libraries.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.protected ? `${entry.name} (protected)` : entry.name}
            </option>
          ))}
        </select>
      </label>
      {folders.length > 1 && (
        <label>
          Folder
          <select
            name={folderField}
            value={folder}
            disabled={disabled}
            onChange={(event) => onChange(library, event.target.value)}
          >
            <option value="">Automatic</option>
            {folders.map((entry) => {
              const capacity = folderCapacity(entry);
              return (
                <option key={entry.id} value={entry.id}>
                  {capacity ? `${folderName(entry)} · ${capacity}` : folderName(entry)}
                </option>
              );
            })}
          </select>
        </label>
      )}
    </>
  );
}

export function DestinationFields(
  props: Omit<Parameters<typeof DestinationPicker>[0], "library" | "folder" | "onChange"> & {
    initialLibrary?: string;
  },
) {
  const [target, setTarget] = useState({
    library:
      props.initialLibrary ??
      (props.placeholder || props.emptyLabel !== undefined ? "" : (props.libraries[0]?.id ?? "")),
    folder: "",
  });
  return (
    <DestinationPicker
      {...props}
      library={target.library}
      folder={target.folder}
      onChange={(library, folder) => setTarget({ library, folder })}
    />
  );
}
