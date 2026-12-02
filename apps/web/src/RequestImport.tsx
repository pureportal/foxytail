import { useEffect, useState } from "react";
import { holdsKind, message } from "@foxytail/features";
import { catalog_libraries, type Api } from "@foxytail/sdk";
import type { Library, MediaRequest } from "@foxytail/contracts";
import { ImportReview } from "./ImportReview";
import { SectionSpinner } from "./Spinner";

export function RequestImport({
  api,
  request,
  download,
  run,
  changed,
}: {
  api: Api;
  request: MediaRequest;
  download: string;
  run: (work: () => Promise<void>) => Promise<void>;
  changed: () => Promise<void>;
}) {
  const [libraries, setLibraries] = useState<Library[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    catalog_libraries(api).then(
      (found) => active && setLibraries(found),
      (failure: unknown) => active && setError(message(failure)),
    );
    return () => {
      active = false;
    };
  }, [api]);
  if (error)
    return (
      <p className="form-error" role="alert">
        {error}
      </p>
    );
  if (!libraries) return <SectionSpinner label="Loading" />;
  return (
    <ImportReview
      api={api}
      download={download}
      libraries={libraries.filter(
        (library) =>
          library.managed &&
          holdsKind(library, request.kind) &&
          (!library.protected || request.protected),
      )}
      run={run}
      changed={changed}
    />
  );
}
