import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { serverConnection, type SavedServer, type ServerConnection } from "@foxytail/sdk";
import { message, ServerDiscovery } from "@foxytail/features";
import { invoke, isWindows } from "./native";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";

interface Props {
  defaultOrigin: string;
  allowLocalHttp: boolean;
  busy?: boolean;
  initialError?: string;
  servers: SavedServer[];
  savedAddressesDamaged: boolean;
  onResetAddresses: () => void;
  onConnect: (
    origin: string,
    invitation?: ServerConnection["invitation"],
    expectedServerId?: string,
  ) => Promise<void>;
  onForget: (server: SavedServer) => Promise<void>;
  onRename: (server: SavedServer, name: string) => void;
  onCancel?: () => void;
  onOffline?: () => void;
}

export function connectionFailure(error: unknown) {
  return error instanceof TypeError
    ? "Could not reach the server. Check the address and that the server is running."
    : error instanceof SyntaxError
      ? "This address did not return a Foxytail server. Check the address."
      : message(error);
}

export function ServerChooser({
  defaultOrigin,
  allowLocalHttp,
  busy = false,
  initialError = "",
  servers,
  savedAddressesDamaged,
  onResetAddresses,
  onConnect,
  onForget,
  onRename,
  onCancel,
  onOffline,
}: Props) {
  const [address, setAddress] = useState(defaultOrigin);
  const [error, setError] = useState(initialError);
  const [httpCorrection, setHttpCorrection] = useState("");
  const [operation, setPending] = useState<"connect" | "forget" | null>(null);
  const pending = operation ?? (busy ? "connect" : null);
  const inFlight = useRef(false);
  const [renaming, setRenaming] = useState<SavedServer | null>(null);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [hint, setHint] = useState<{ origin: string; serverId: string } | null>(null);
  const connectButton = useRef<HTMLButtonElement>(null);
  const [discovery] = useState(
    () =>
      new ServerDiscovery(
        () => invoke("discover_servers"),
        () => invoke<void>("cancel_server_discovery"),
      ),
  );
  const discovered = useSyncExternalStore(discovery.subscribe, discovery.getSnapshot);
  const discoveryBusy = discovered.searching || discovered.cancelling;
  useEffect(
    () => () => {
      void discovery.cancel();
    },
    [discovery],
  );

  async function connect(value: string) {
    if (inFlight.current || busy || discoveryBusy) return;
    setError("");
    setHttpCorrection("");
    let connection: ServerConnection;
    try {
      connection = serverConnection(value, allowLocalHttp);
    } catch (error) {
      setError(
        error instanceof TypeError ? "Enter a server address, including https://." : message(error),
      );
      return;
    }
    const target = new URL(connection.origin);
    const localServer = defaultOrigin ? new URL(defaultOrigin) : null;
    if (
      allowLocalHttp &&
      localServer?.protocol === "http:" &&
      target.protocol === "https:" &&
      target.host === localServer.host
    ) {
      setError(`This server uses HTTP. Connect to ${localServer.origin}.`);
      setHttpCorrection(localServer.origin);
      return;
    }
    inFlight.current = true;
    setPending("connect");
    try {
      await onConnect(
        connection.origin,
        connection.invitation,
        hint?.origin === connection.origin ? hint.serverId : undefined,
      );
    } catch (error) {
      setError(connectionFailure(error));
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  async function forget(server: SavedServer) {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setPending("forget");
    setError("");
    try {
      await onForget(server);
    } catch (error) {
      setError(message(error));
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  return (
    <main className="connection-page">
      <section className="connection-card">
        <h1>Connect to server</h1>
        {savedAddressesDamaged && (
          <>
            <div className="form-error" role="alert">
              <p>{error || "Saved server addresses could not be read. Reset them to reconnect."}</p>
            </div>
            <button
              onClick={() => {
                setError("");
                try {
                  onResetAddresses();
                } catch {
                  setError(
                    "Saved addresses could not be reset. Allow local storage and try again.",
                  );
                }
              }}
            >
              Reset saved addresses
            </button>
            {onCancel && <button onClick={onCancel}>Cancel</button>}
          </>
        )}
        {!savedAddressesDamaged && (
          <form
            aria-busy={pending !== null}
            onSubmit={(event) => {
              event.preventDefault();
              void connect(address);
            }}
          >
            <label>
              Server address
              <input
                required
                type="url"
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                value={address}
                disabled={pending !== null}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "connection-error" : undefined}
                onChange={(event) => {
                  setAddress(event.target.value);
                  setHint(null);
                  setError("");
                  setHttpCorrection("");
                }}
              />
            </label>
            {error && (
              <div className="form-error" id="connection-error" role="alert">
                <p>{error}</p>
                {httpCorrection && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddress(httpCorrection);
                      void connect(httpCorrection);
                    }}
                  >
                    Use HTTP
                  </button>
                )}
              </div>
            )}
            <button
              ref={connectButton}
              className="primary"
              disabled={pending !== null || discoveryBusy}
            >
              {pending === "connect" && <Spinner />}
              {pending === "connect" ? "Connecting…" : "Connect"}
            </button>
            {onCancel && (
              <button type="button" disabled={pending !== null} onClick={onCancel}>
                Cancel
              </button>
            )}
          </form>
        )}
        {isWindows() && !savedAddressesDamaged && (
          <>
            <div className="saved-server-actions server-discovery">
              <button
                disabled={pending !== null || discoveryBusy}
                onClick={() => void discovery.search()}
              >
                {discovered.cancelling
                  ? "Stopping…"
                  : discovered.searching
                    ? "Searching…"
                    : "Find servers"}
              </button>
              {discovered.searching && (
                <button onClick={() => void discovery.cancel()}>Cancel search</button>
              )}
            </div>
            {discovered.error && (
              <p role="alert" className="form-error">
                {discovered.error}
              </p>
            )}
            {discovered.complete && discovered.servers.length === 0 && (
              <p role="status">No servers found. Enter a server URL.</p>
            )}
            {discovered.servers.length > 0 && (
              <ul className="saved-servers" aria-label="Discovered servers">
                {discovered.servers.map((server) => (
                  <li key={server.origin}>
                    <button
                      className="saved-server"
                      disabled={pending !== null}
                      aria-pressed={hint?.origin === server.origin}
                      onClick={() => {
                        setAddress(server.origin);
                        setHint({ origin: server.origin, serverId: server.server_id });
                        setError("");
                        setHttpCorrection("");
                        connectButton.current?.focus();
                      }}
                    >
                      <strong>{server.name}</strong>
                      <span>{server.origin}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {servers.length > 0 && (
          <ul className="saved-servers" aria-label="Saved servers" aria-busy={pending === "forget"}>
            {servers.map((server) => (
              <li key={server.origin}>
                <div className="saved-server-actions">
                  <button
                    className="saved-server"
                    disabled={pending !== null}
                    onClick={() => void connect(server.origin)}
                  >
                    <strong>{server.name}</strong>
                    <span>{server.origin}</span>
                  </button>
                  <button
                    disabled={pending !== null}
                    aria-label={`Rename ${server.name} at ${server.origin}`}
                    onClick={() => {
                      setRenaming(server);
                      setName(server.name);
                      setNameError("");
                    }}
                  >
                    Rename
                  </button>
                  <button
                    disabled={pending !== null}
                    aria-label={`Forget ${server.name} at ${server.origin}`}
                    onClick={() => void forget(server)}
                  >
                    Forget
                  </button>
                </div>
                {renaming?.origin === server.origin && (
                  <form
                    className="saved-server-name"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (inFlight.current) return;
                      try {
                        onRename(server, name);
                        setRenaming(null);
                        setNameError("");
                      } catch (error) {
                        setNameError(
                          error instanceof DOMException
                            ? error.name === "QuotaExceededError"
                              ? "Server name could not be saved. Free some browser storage and try again."
                              : "Server name could not be saved. Allow local storage and try again."
                            : message(error),
                        );
                      }
                    }}
                  >
                    <label>
                      Server name
                      <input
                        autoFocus
                        required
                        maxLength={200}
                        value={name}
                        disabled={pending !== null}
                        aria-invalid={Boolean(nameError)}
                        aria-describedby={nameError ? "server-name-error" : undefined}
                        onChange={(event) => {
                          setName(event.target.value);
                          setNameError("");
                        }}
                      />
                    </label>
                    {nameError && (
                      <p id="server-name-error" role="alert">
                        {nameError}
                      </p>
                    )}
                    <div className="saved-server-actions">
                      <button className="primary" disabled={pending !== null}>
                        Save name
                      </button>
                      <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() => setRenaming(null)}
                      >
                        Cancel rename
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {onOffline && (
          <button type="button" className="button-with-icon" onClick={onOffline}>
            <Icon name="offline" />
            Play offline
          </button>
        )}
      </section>
    </main>
  );
}
