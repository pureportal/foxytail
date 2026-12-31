import { useId, useState } from "react";
import { checkServer, type Api } from "@foxytail/sdk";
import QRCode from "qrcode";
import { StableLabel } from "../StableLabel";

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
  return (
    <section className="settings-section">
      <h2>Connection details</h2>
      <p className="connection-address">{publicUrl || api.origin || window.location.origin}</p>
      <div className="row">
        {publicUrl && (
          <>
            <button
              disabled={!publicUrl}
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(publicUrl);
                  setStatus("URL copied.");
                })
              }
            >
              Copy URL
            </button>
            <button
              disabled={!publicUrl}
              aria-expanded={visible}
              aria-controls={id}
              onClick={() =>
                visible
                  ? setVisible(false)
                  : void run(async () => {
                      setQr(await QRCode.toDataURL(publicUrl, { width: 256, margin: 2 }));
                      setVisible(true);
                    })
              }
            >
              <StableLabel
                value={visible ? "Hide QR" : "Show QR"}
                options={["Show QR", "Hide QR"]}
              />
            </button>
          </>
        )}
        <button
          disabled={testing}
          onClick={() => {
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
          }}
        >
          <StableLabel
            value={testing ? "Testing…" : "Test connection"}
            options={["Test connection", "Testing…"]}
          />
        </button>
        <span role="status">{status}</span>
      </div>
      <div id={id} hidden={!visible}>
        {qr && (
          <img className="qr" src={qr} alt="Server address QR code" width="220" height="220" />
        )}
      </div>
    </section>
  );
}
