import { useEffect, useState } from "react";
import type { RemoteReceiver } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { message, watchRemoteReceivers } from "@foxytail/features";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { SectionSpinner } from "./Spinner";
import "./remote-playback.css";

type Props = {
  api: Api;
  target: RemoteReceiver | null;
  choose: (target: RemoteReceiver | null) => void;
  stop: () => void;
};

export function RemotePlaybackButton(props: Props) {
  const [open, setOpen] = useState(false);
  const { target } = props;
  return (
    <>
      <button
        className={target ? "button-with-icon remote-target" : "icon-button"}
        aria-label={target ? `Playing on ${target.name}` : "Play on TV"}
        aria-pressed={Boolean(target)}
        onClick={() => setOpen(true)}
      >
        <Icon name="cast" />
        {target && <span className="app-action-label">{target.name}</span>}
      </button>
      {open && <RemotePicker {...props} close={() => setOpen(false)} />}
    </>
  );
}

function RemotePicker({ api, target, choose, stop, close }: Props & { close: () => void }) {
  const [receivers, setReceivers] = useState<RemoteReceiver[] | null>(null);
  const [error, setError] = useState("");
  useEffect(
    () =>
      watchRemoteReceivers(
        api,
        (next) => {
          setReceivers(next);
          setError("");
        },
        (failure) => setError(message(failure)),
      ),
    [api],
  );
  const pick = (receiver: RemoteReceiver | null) => {
    choose(receiver);
    close();
  };
  return (
    <Modal title="Play on" onClose={close}>
      <div className="remote-picker">
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <ul className="remote-receivers">
          <li>
            <button aria-pressed={!target} onClick={() => pick(null)}>
              <Icon name="devices" />
              <span>This device</span>
            </button>
          </li>
          {receivers?.map((receiver) => (
            <li key={receiver.id}>
              <button aria-pressed={target?.id === receiver.id} onClick={() => pick(receiver)}>
                <Icon name="series" />
                <span>{receiver.name}</span>
                {!receiver.local && <small>Remote</small>}
              </button>
            </li>
          ))}
        </ul>
        {receivers === null ? (
          <SectionSpinner label="Finding TVs" />
        ) : (
          receivers.length === 0 && <p className="remote-empty">No TVs available</p>
        )}
        {target && (
          <button
            className="button-with-icon"
            onClick={() => {
              stop();
              close();
            }}
          >
            <Icon name="close" />
            Stop on {target.name}
          </button>
        )}
      </div>
    </Modal>
  );
}
