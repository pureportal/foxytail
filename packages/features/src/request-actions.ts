import type { MediaRequest } from "@foxytail/contracts";

const reviewReasons = ["import_identity_review", "import_scope_unresolved"];
const recheckReasons = [...reviewReasons, "import_identity_mismatch", "import_manifest_changed"];
const importReasons = ["import_failed", "import_storage_full"];

export type RequestActions = {
  reviewFiles: boolean;
  checkAgain: boolean;
  retryImport: boolean;
  searchAgain: boolean;
  discardsDownload: boolean;
};

export function requestActions(request: MediaRequest): RequestActions {
  const reason = request.reason ?? "";
  const attention = request.status === "needs_attention";
  const download = Boolean(request.download?.download_id);
  const retryImport = attention && importReasons.includes(reason);
  const activity = request.activity;
  const idle =
    request.status === "monitoring" &&
    !request.submission_pending &&
    Boolean(activity?.last_search_at) &&
    !activity?.searching;
  return {
    reviewFiles: attention && download && reviewReasons.includes(reason),
    checkAgain: attention && download && recheckReasons.includes(reason),
    retryImport,
    searchAgain: (attention && !retryImport) || idle,
    discardsDownload: attention && download && !retryImport,
  };
}
