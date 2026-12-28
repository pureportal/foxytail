import { useMemo, useState, useSyncExternalStore } from "react";
import type { RemoteCommand, RemoteReceiver } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { RemoteControl, message } from "@foxytail/features";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { RemoteControls } from "./RemoteControls";
import { SectionSpinner } from "./Spinner";
import "./remote-playback.css";

type Props = {
  api: Api;
  target: RemoteReceiver | null;
  choose: (target: RemoteReceiver | null) => void;
  onContinue: (receiver: RemoteReceiver) => void;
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
      {open && <RemotePanel {...props} close={() => setOpen(false)} />}
    </>
  );
}

function RemotePanel({ api, target, choose, onContinue, close }: Props & { close: () => void }) {
  const control = useMemo(() => new RemoteControl(api), [api]);
  const { receivers, readAt, error } = useSyncExternalStore(control.subscribe, control.getSnapshot);
  const [sendError, setSendError] = useState<unknown>(null);
  const problem = sendError ?? error;
  const active = receivers?.find((receiver) => receiver.id === target?.id);
  const pick = (receiver: RemoteReceiver | null) => {
    choose(receiver);
    if (!receiver?.playback) close();
  };
  const send = (receiver: RemoteReceiver, command: RemoteCommand) => {
    setSendError(null);
    void control.send(receiver.id, command).catch(setSendError);
  };
  return (
    <Modal title={active?.playback ? active.name : "Play on"} onClose={close}>
      <div className="remote-picker">
        {problem !== null && (
          <div className="form-error" role="alert">
            {message(problem)}
          </div>
        )}
        {active?.playback && (
          <RemoteControls
            receiver={active}
            readAt={readAt}
            send={(command) => send(active, command)}
            onContinue={() => {
              close();
              onContinue(active);
            }}
          />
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
                {receiver.playback ? (
                  <small>{receiver.playback.title}</small>
                ) : (
                  !receiver.local && <small>Remote</small>
                )}
              </button>
            </li>
          ))}
        </ul>
        {receivers === null ? (
          <SectionSpinner label="Finding TVs" />
        ) : (
          receivers.length === 0 && <p className="remote-empty">No TVs available</p>
        )}
      </div>
    </Modal>
  );
}
