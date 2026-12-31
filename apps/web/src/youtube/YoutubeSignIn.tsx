import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  cancel_youtube_sign_in,
  start_youtube_sign_in,
  poll_youtube_sign_in,
  type Api,
} from "@foxytail/sdk";
import type { YoutubeAccount } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";

function useQrCode(url: string | undefined) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let active = true;
    void QRCode.toDataURL(url, { margin: 1, width: 200 }).then(
      (data) => active && setImage(data),
      () => active && setImage(null),
    );
    return () => {
      active = false;
    };
  }, [url]);
  return url ? image : null;
}

export function YoutubeSignIn({
  api,
  account,
  onChange,
}: {
  api: Api;
  account: YoutubeAccount;
  onChange: (account: YoutubeAccount) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const pending = account.signIn;
  const qr = useQrCode(pending?.url);
  useEffect(() => {
    if (!pending) return;
    let active = true;
    const timer = window.setTimeout(
      () =>
        void poll_youtube_sign_in(api).then(
          (next) => active && onChange(next),
          (failure: unknown) => {
            if (!active) return;
            setError(message(failure));
            onChange({ ...account, signIn: null });
          },
        ),
      Math.max(2, pending.intervalSeconds) * 1000,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [api, account, pending, onChange]);
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      onChange(await start_youtube_sign_in(api));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  const copy = (code: string) => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(code).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <section className="yt-sign-in" aria-labelledby="yt-sign-in-title">
      <span className="yt-sign-in-mark" aria-hidden="true">
        <Icon name="youtube" />
      </span>
      <h1 id="yt-sign-in-title">YouTube</h1>
      <p className="yt-terms">
        By signing in you agree to the{" "}
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer noopener">
          YouTube Terms of Service
        </a>{" "}
        and the{" "}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer noopener">
          Google Privacy Policy
        </a>
        .
      </p>
      {pending ? (
        <div className="yt-device">
          <p className="yt-device-hint">
            Enter this code at{" "}
            <a href={pending.url} target="_blank" rel="noreferrer noopener">
              {pending.url.replace(/^https?:\/\/(www\.)?/, "")}
            </a>
          </p>
          <button
            type="button"
            className="yt-device-code"
            aria-label={`Copy code ${pending.code}`}
            onClick={() => copy(pending.code)}
          >
            <span>{pending.code}</span>
            <Icon name={copied ? "check" : "copy"} />
          </button>
          <button
            type="button"
            className="primary button-with-icon"
            onClick={() => {
              copy(pending.code);
              window.open(pending.url, "_blank", "noopener");
            }}
          >
            <Icon name="external" />
            Copy code and open Google
          </button>
          <span className="yt-device-qr">
            {qr && <img src={qr} alt="QR code for the sign-in page" />}
          </span>
          <p className="yt-waiting">
            <Spinner />
            Waiting for Google
          </p>
          <button
            type="button"
            onClick={() =>
              void cancel_youtube_sign_in(api).then(
                () => onChange({ ...account, signIn: null }),
                (failure: unknown) => setError(message(failure)),
              )
            }
          >
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="primary" disabled={busy} onClick={() => void start()}>
          {busy && <Spinner label="Starting sign-in" />}
          <Icon name="signIn" />
          Sign in with Google
        </button>
      )}
      {error && <ErrorNotice message={error} />}
    </section>
  );
}
