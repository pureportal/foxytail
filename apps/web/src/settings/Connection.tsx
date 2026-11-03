import { useId, useState } from "react";
import { checkServer, type Api } from "@foxytail/sdk";
import QRCode from "qrcode";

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
              {visible ? "Hide QR" : "Show QR"}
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
          {testing ? "Testing…" : "Test connection"}
        </button>
      </div>
      <div id={id} hidden={!visible}>
        {qr && (
          <img className="qr" src={qr} alt="Server address QR code" width="220" height="220" />
        )}
      </div>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
