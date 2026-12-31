import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { DeviceInvitations, deviceInvitationStatusLabels, message } from "@foxytail/features";
import QRCode from "qrcode";
import { ErrorNotice } from "./ErrorNotice";
import { Spinner } from "./Spinner";
import { StableLabel } from "./StableLabel";

export function DeviceInvitation({
  api,
  identity,
  onCode,
  onBusyChange,
}: {
  api: Api;
  identity: Identity;
  onCode: (code: string | undefined) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const model = useMemo(
    () => new DeviceInvitations(api.sessionClient()),
    [api, identity.sessionId, identity.profileId, identity.permissionsVersion],
  );
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [image, setImage] = useState("");
  const [imageError, setImageError] = useState("");
  const [copied, setCopied] = useState(false);
  const status = state.review?.status ?? "pending";
  const terminal = ["consumed", "denied", "cancelled", "expired"].includes(status);
  const uri =
    state.invitation && !state.error && !terminal && !state.review?.userCode && status === "pending"
      ? state.invitation.invitationUri
      : "";
  const currentUri = useRef(uri);
  currentUri.current = uri;
  useEffect(() => () => model.clear(), [model]);
  useEffect(() => {
    onBusyChange(state.busy);
    return () => onBusyChange(false);
  }, [state.busy, onBusyChange]);
  useEffect(() => {
    onCode(state.review?.userCode ?? undefined);
  }, [state.review?.userCode, onCode]);
  useEffect(() => {
    let active = true;
    setImage("");
    setImageError("");
    setCopied(false);
    if (uri)
      void QRCode.toDataURL(uri, { margin: 2, width: 240 }).then(
        (image) => {
          if (active) setImage(image);
        },
        () => {
          if (active) setImageError("QR code could not be created. Copy the invitation instead.");
        },
      );
    return () => {
      active = false;
    };
  }, [uri]);
  useEffect(() => {
    if (!state.invitation || state.busy || terminal || state.error) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (document.hidden) return;
      await model.refresh();
      if (!stopped) timer = setTimeout(() => void refresh(), 3000);
    };
    const visible = () => {
      clearTimeout(timer);
      if (!document.hidden) void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [model, state.invitation, state.busy, terminal, state.error]);
  return (
    <div className="device-invitation" aria-busy={state.busy}>
      {!state.invitation ? (
        <button className="primary" disabled={state.busy} onClick={() => void model.create()}>
          {state.busy && <Spinner />}Create invitation
        </button>
      ) : (
        <>
          <div className="invitation-summary">
            <p role="status">{deviceInvitationStatusLabels[status]}</p>
            {!terminal && (
              <time dateTime={state.invitation.expiresAt}>
                Expires{" "}
                {new Date(state.invitation.expiresAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            )}
          </div>
          {image && uri ? (
            <img
              className="qr"
              src={image}
              alt="Device invitation QR code"
              width={220}
              height={220}
            />
          ) : (
            <span className="qr" data-empty={!uri || undefined} />
          )}
          {uri && (
            <button
              disabled={state.busy}
              onClick={() => {
                void navigator.clipboard.writeText(uri).then(
                  () => {
                    if (currentUri.current === uri) setCopied(true);
                  },
                  () => {
                    if (currentUri.current === uri)
                      setImageError(
                        "Invitation could not be copied. Allow clipboard access and try again.",
                      );
                  },
                );
              }}
            >
              <StableLabel
                value={copied ? "Invitation copied" : "Copy invitation"}
                options={["Copy invitation", "Invitation copied"]}
              />
            </button>
          )}
          {imageError && <ErrorNotice message={imageError} />}
          {terminal ? (
            <button onClick={() => model.clear()}>Close invitation</button>
          ) : (
            <button disabled={state.busy} onClick={() => void model.cancel()}>
              {state.busy && <Spinner />}Cancel invitation
            </button>
          )}
        </>
      )}
      {state.error !== null && (
        <ErrorNotice message={message(state.error)}>
          {state.invitation && (
            <button type="button" disabled={state.busy} onClick={() => void model.refresh()}>
              Retry invitation
            </button>
          )}
        </ErrorNotice>
      )}
    </div>
  );
}
