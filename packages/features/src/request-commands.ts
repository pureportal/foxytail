import type { MediaRequest } from "@foxytail/contracts";
import { isBookKind } from "./books.ts";
import { offersReleaseChoice } from "./release-choice.ts";
import { requestActions } from "./request-actions.ts";

export type RequestCommandKey =
  | "approve"
  | "reject"
  | "reviewFiles"
  | "checkAgain"
  | "retry"
  | "searchAgain"
  | "media"
  | "chooseRelease"
  | "episodes"
  | "searches"
  | "cancel";

export type RequestCommand = {
  key: RequestCommandKey;
  label: string;
  icon:
    | "book"
    | "check"
    | "close"
    | "download"
    | "history"
    | "movies"
    | "music"
    | "refresh"
    | "replay"
    | "search"
    | "series"
    | "text"
    | "trash";
  primary?: boolean;
  danger?: boolean;
};

const pendingMedia = ["episodes_pending", "media_pending", "languages_pending"];
const cancellable = ["awaiting_approval", "monitoring", "needs_attention"];

function mediaCommand(kind: string): RequestCommand {
  if (isBookKind(kind)) return { key: "media", label: "Open book", icon: "book" };
  if (kind === "music") return { key: "media", label: "Open album", icon: "music" };
  return { key: "media", label: "View media", icon: "movies" };
}

function administration(request: MediaRequest): (RequestCommand | false)[] {
  const actions = requestActions(request);
  const awaiting = request.status === "awaiting_approval";
  return [
    awaiting && { key: "approve", label: "Approve", icon: "check", primary: true },
    awaiting && { key: "reject", label: "Reject", icon: "close" },
    actions.reviewFiles && {
      key: "reviewFiles",
      label: "Review files",
      icon: "text",
      primary: true,
    },
    actions.checkAgain && {
      key: "checkAgain",
      label: "Check again",
      icon: "refresh",
      primary: !actions.reviewFiles,
    },
    actions.retryImport && { key: "retry", label: "Retry import", icon: "replay", primary: true },
    actions.searchAgain && {
      key: "searchAgain",
      label: "Search again",
      icon: "search",
      primary: !actions.checkAgain && request.status !== "monitoring",
    },
    offersReleaseChoice(request) && {
      key: "chooseRelease",
      label: "Choose release",
      icon: "download",
      primary: true,
    },
  ];
}

export function requestCommands(request: MediaRequest, admin: boolean): RequestCommand[] {
  const showsMedia = request.status === "available" || pendingMedia.includes(request.reason ?? "");
  const commands: (RequestCommand | false)[] = [
    ...(admin ? administration(request) : []),
    showsMedia && mediaCommand(request.kind),
    (request.scope.type === "season" || Boolean(request.episodeSummary)) && {
      key: "episodes",
      label: "Episodes",
      icon: "series",
    },
    admin &&
      Boolean(request.activity?.lastSearchAt) && {
        key: "searches",
        label: "Search history",
        icon: "history",
      },
    cancellable.includes(request.status) && {
      key: "cancel",
      label: "Cancel request",
      icon: "trash",
      danger: true,
    },
  ];
  return commands.filter((command) => command !== false);
}
