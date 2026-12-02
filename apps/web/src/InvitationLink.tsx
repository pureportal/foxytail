import { useEffect, useState } from "react";
import { serverConnection, type ServerConnection } from "@foxytail/sdk";
import QRCode from "qrcode";
import { Brand } from "./Brand";
import { SectionSpinner } from "./Spinner";

export function InvitationLink() {
  const [connection] = useState<ServerConnection | null>(() => {
    const value = window.location.href;
    window.history.replaceState(null, "", "/pair");
    try {
      const connection = serverConnection(value, true);
      return connection.invitation ? connection : null;
    } catch {
      return null;
    }
  });
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const invitation = connection?.invitation;
  const url = invitation
    ? `${connection.origin}/pair#server_id=${invitation.serverId}&invitation=${invitation.code}`
    : "";
  useEffect(() => {
    if (!url) return;
    let active = true;
    void QRCode.toDataURL(url, { margin: 2, width: 240 }).then(
      (value) => {
        if (active) setImage(value);
      },
      () => {
        if (active) setError("QR code could not be created. Copy the invitation instead.");
      },
    );
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <main className="connection-page">
      <section className="connection-card invitation-link">
        <Brand />
        <h1>Pair device</h1>
        {connection && invitation ? (
          <>
            <p className="server-address">{connection.origin}</p>
            <p>Scan in Foxytail or paste the invitation into its server field.</p>
            {image ? (
              <img className="qr" src={image} alt="Device invitation QR code" />
            ) : (
              !error && <SectionSpinner label="Creating QR code" />
            )}
            <button
              className="primary"
              onClick={() => {
                void navigator.clipboard.writeText(url).then(
                  () => setCopied(true),
                  () =>
                    setError(
                      "Invitation could not be copied. Allow clipboard access and try again.",
                    ),
                );
              }}
            >
              {copied ? "Invitation copied" : "Copy invitation"}
            </button>
            {error && <p role="alert">{error}</p>}
          </>
        ) : (
          <p role="alert">Invitation is missing or invalid. Ask for a new invitation.</p>
        )}
      </section>
    </main>
  );
}
