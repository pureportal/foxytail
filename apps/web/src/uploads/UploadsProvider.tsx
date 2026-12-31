import { UploadQueue, message } from "@foxytail/features";
import type { Identity, UploadTarget } from "@foxytail/contracts";
import { ApiError, type Api } from "@foxytail/sdk";
import {
  createContext,
  lazy,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Modal } from "../Modal";
import { ScreenLoader } from "../ScreenLoader";
import { notify } from "../Toasts";
import { UploadsTray } from "./UploadsTray";
import "./uploads.css";

const SettingsApproval = lazy(() =>
  import("../settings/SettingsApproval").then((module) => ({ default: module.SettingsApproval })),
);

interface UploadRequest {
  files: File[];
  target: UploadTarget;
  title: string;
}

interface ApprovalRequest extends UploadRequest {
  settle: (added: boolean) => void;
}

interface Uploads {
  queue: UploadQueue;
  upload: (files: File[], target: UploadTarget, title: string) => Promise<boolean>;
}

const UploadsContext = createContext<Uploads | null>(null);

async function send(
  queue: UploadQueue,
  request: UploadRequest,
  requestApproval: (request: ApprovalRequest) => void,
): Promise<boolean> {
  for (const [index, file] of request.files.entries()) {
    try {
      await queue.add(file, request.target, request.title);
    } catch (error) {
      if (error instanceof ApiError && error.code === "approval_required")
        return new Promise((settle) =>
          requestApproval({ ...request, files: request.files.slice(index), settle }),
        );
      notify(message(error));
      return false;
    }
  }
  return true;
}

export function UploadsProvider({
  api,
  enabled,
  onIdentity,
  children,
}: {
  api: Api;
  enabled: boolean;
  onIdentity: (identity: Identity) => void;
  children: ReactNode;
}) {
  const queue = useMemo(
    () => (enabled ? new UploadQueue(api, globalThis.localStorage ?? null) : null),
    [api, enabled],
  );
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  useEffect(() => {
    if (!queue) return;
    void queue.sync().catch((error) => notify(message(error)));
    return () => {
      queue.stop();
      setApproval(null);
    };
  }, [queue]);
  const uploads = useMemo(
    () =>
      queue && {
        queue,
        upload: (files: File[], target: UploadTarget, title: string) =>
          send(queue, { files, target, title }, setApproval),
      },
    [queue],
  );
  return (
    <UploadsContext.Provider value={uploads}>
      {children}
      {queue && <UploadsTray queue={queue} />}
      {queue && approval && api.identity && (
        <Modal
          title="Upload"
          steady="compact"
          onClose={() => {
            approval.settle(false);
            setApproval(null);
          }}
        >
          <ScreenLoader>
            <SettingsApproval
              api={api}
              identity={api.identity}
              onIdentity={(identity) => {
                onIdentity(identity);
                setApproval(null);
                void send(queue, approval, setApproval).then(approval.settle);
              }}
            />
          </ScreenLoader>
        </Modal>
      )}
    </UploadsContext.Provider>
  );
}

export function useUploads() {
  return useContext(UploadsContext);
}

export function useUploadDrop(target: UploadTarget | null, title: string, onImported?: () => void) {
  const uploads = useUploads();
  const [over, setOver] = useState(false);
  const key = target ? JSON.stringify(target) : null;
  useEffect(() => {
    if (!uploads || !key) return;
    const destination = JSON.parse(key) as UploadTarget;
    let depth = 0;
    const carriesFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setOver(true);
    };
    const hover = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = 0;
      setOver(false);
      if (event.defaultPrevented) return;
      event.preventDefault();
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length) void uploads.upload(files, destination, title);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", hover);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", hover);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [uploads, key, title]);
  useEffect(() => {
    if (!uploads || !onImported) return;
    return uploads.queue.onImported(() => onImported());
  }, [uploads, onImported]);
  return over;
}

export function DropOverlay({ visible, title }: { visible: boolean; title: string }) {
  if (!visible) return null;
  return (
    <div className="upload-drop-overlay" aria-hidden="true">
      <p>Add to {title}</p>
    </div>
  );
}
