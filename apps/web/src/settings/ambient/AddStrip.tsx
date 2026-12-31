import { useCallback, useEffect, useState } from "react";
import {
  ambientController,
  message,
  type AmbientController,
  type WledDevice,
} from "@foxytail/features";
import { Icon } from "../../Icon";
import { Modal } from "../../Modal";
import { Spinner } from "../../Spinner";
import { discoverWled, inspectWled } from "./desktopAmbient";

export function AddStrip({
  existing,
  add,
  close,
}: {
  existing: string[];
  add: (controller: AmbientController) => void;
  close: () => void;
}) {
  const [devices, setDevices] = useState<WledDevice[]>([]);
  const [searching, setSearching] = useState(true);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [host, setHost] = useState("");
  const [error, setError] = useState("");
  const search = useCallback(async () => {
    setSearching(true);
    setError("");
    try {
      setDevices(await discoverWled());
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSearching(false);
    }
  }, []);
  useEffect(() => void search(), [search]);
  const connect = async (address: string) => {
    setConnecting(address);
    setError("");
    try {
      add(ambientController(address, await inspectWled(address)));
    } catch (failure) {
      setError(message(failure));
      setConnecting(null);
    }
  };
  const found = devices.filter((device) => !existing.includes(device.host));
  return (
    <Modal title="Add LED strip" onClose={close} className="strip-add-modal">
      <div className="strip-search">
        {searching ? (
          <Spinner label="Searching" large />
        ) : found.length ? (
          <ul>
            {found.map((device) => (
              <li key={device.host}>
                <button
                  type="button"
                  disabled={connecting !== null}
                  onClick={() => void connect(device.host)}
                >
                  <Icon name="lightbulb" />
                  {device.name}
                  <span>{device.host}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p>No WLED strips found</p>
            <button type="button" className="button-with-icon" onClick={() => void search()}>
              <Icon name="refresh" />
              Search again
            </button>
          </>
        )}
      </div>
      <form
        className="strip-manual"
        onSubmit={(event) => {
          event.preventDefault();
          void connect(host.trim());
        }}
      >
        <label>
          IP address
          <input
            value={host}
            spellCheck={false}
            placeholder="192.168.1.50"
            onChange={(event) => setHost(event.target.value)}
          />
        </label>
        <button type="submit" disabled={!host.trim() || connecting !== null}>
          {connecting && <Spinner />}
          Add
        </button>
        <p role="alert" className="strip-field-error">
          {error}
        </p>
      </form>
    </Modal>
  );
}
