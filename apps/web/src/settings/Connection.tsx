import { useId, useState } from "react";
import { checkServer, type Api } from "@foxytail/sdk";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { StableLabel } from "../StableLabel";
import "./connection.css";

export function ConnectionSettings({
  api,
  publicUrl,
  run,
}: {
  api: Api;
  publicUrl: string;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [qr, setQr] = useState("");
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState("");
  const [testing, setTesting] = useState(false);
  const id = useId();
  const showQr = () =>
    void run(async () => {
      setQr(await QRCode.toDataURL(publicUrl, { width: 256, margin: 2 }));
      setVisible(true);
    });
  const copy = () =>
    void run(async () => {
      await navigator.clipboard.writeText(publicUrl);
      setStatus("URL copied.");
    });
  const test = () => {
    setTesting(true);
    setStatus("");
    void run(async () => {
      try {
        await checkServer(api.origin || location.origin);
        setStatus("Server is reachable.");
      } finally {
        setTesting(false);
      }
    });
  };
  return (
    <section className="settings-section">
      <h3>Address</h3>
      <div className="connection-address">
        <code>{publicUrl || api.origin || window.location.origin}</code>
        {publicUrl && (
          <button className="icon-button" aria-label="Copy URL" onClick={copy}>
            <Icon name="copy" />
          </button>
        )}
      </div>
      <div className="form-actions">
        <button disabled={testing} onClick={test}>
          <StableLabel
            value={testing ? "Testing…" : "Test connection"}
            options={["Test connection", "Testing…"]}
          />
        </button>
        {publicUrl && (
          <button
            aria-expanded={visible}
            aria-controls={id}
            onClick={() => (visible ? setVisible(false) : showQr())}
          >
            <StableLabel value={visible ? "Hide QR" : "Show QR"} options={["Show QR", "Hide QR"]} />
          </button>
        )}
        <span role="status">{status}</span>
      </div>
      <div id={id} className="connection-qr" hidden={!visible}>
        {qr && (
          <img className="qr" src={qr} alt="Server address QR code" width="220" height="220" />
        )}
      </div>
    </section>
  );
}
