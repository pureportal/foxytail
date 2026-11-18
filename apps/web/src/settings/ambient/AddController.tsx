import { useEffect, useState } from "react";
import { ambientController, type AmbientController, type WledDevice } from "@foxytail/features";
import { Icon } from "../../Icon";
import { Modal } from "../../Modal";
import { Spinner } from "../../Spinner";
import { discoverWled, inspectWled } from "./desktopAmbient";

export function AddController({
  existing,
  add,
  close,
}: {
  existing: readonly string[];
  add: (controller: AmbientController) => void;
  close: () => void;
}) {
  const [devices, setDevices] = useState<WledDevice[] | null>(null);
  const [host, setHost] = useState("");
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    discoverWled().then(
      (found) => live && setDevices(found),
      () => live && setDevices([]),
    );
    return () => {
      live = false;
    };
  }, []);
  const manual = host.trim();
  const connect = async (target: string) => {
    setConnecting(target);
    setError(null);
    try {
      add(ambientController(target, await inspectWled(target)));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setConnecting(null);
    }
  };
  const available = devices?.filter((device) => !existing.includes(device.host)) ?? [];
  return (
    <Modal title="Add controller" onClose={close} busy={connecting !== null}>
      <div className="ambient-fields">
        {devices === null ? (
          <p className="muted">
            <Spinner /> Searching…
          </p>
        ) : (
          available.length > 0 && (
            <ul className="ambient-discovered">
              {available.map((device) => (
                <li key={device.host}>
                  <button
                    type="button"
                    className="button-with-icon"
                    disabled={connecting !== null}
                    aria-busy={connecting === device.host}
                    onClick={() => void connect(device.host)}
                  >
                    <Icon name="lightbulb" />
                    <span>{device.name}</span>
                    <span className="muted">{device.host}</span>
                  </button>
                </li>
              ))}
            </ul>
          )
        )}
        <form
          className="ambient-manual"
          onSubmit={(event) => {
            event.preventDefault();
            if (manual && !existing.includes(manual)) void connect(manual);
          }}
        >
          <label>
            Address
            <input
              value={host}
              onChange={(event) => setHost(event.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode="url"
            />
          </label>
          <button
            type="submit"
            className="primary"
            disabled={!manual || existing.includes(manual) || connecting !== null}
            aria-busy={connecting === manual}
          >
            Add
          </button>
        </form>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
