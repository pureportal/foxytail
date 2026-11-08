import { useEffect, useState } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import { message, type OfflineLibrary } from "@foxytail/features";

export function useOfflineSync(
  library: OfflineLibrary | null,
  api: Api | null,
  owner: string | null,
) {
  const [error, setError] = useState("");
  useEffect(() => {
    if (!library || !api || !owner) return;
    return library.keepInSync(api, owner, (failure) =>
      setError(
        failure === null || (failure instanceof ApiError && failure.status === 401)
          ? ""
          : message(failure),
      ),
    );
  }, [library, api, owner]);
  return error;
}
