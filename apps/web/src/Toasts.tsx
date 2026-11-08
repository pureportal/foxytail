import { useSyncExternalStore } from "react";
import { Icon } from "./Icon";
import "./toasts.css";

type Toast = { id: number; message: string };

const visibleFor = 4000;
const listeners = new Set<() => void>();
let toasts: Toast[] = [];
let lastId = 0;

function publish(next: Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notify(message: string) {
  const id = ++lastId;
  publish([...toasts.filter((toast) => toast.message !== message), { id, message }]);
  setTimeout(() => publish(toasts.filter((toast) => toast.id !== id)), visibleFor);
}

export function Toasts() {
  const current = useSyncExternalStore(subscribe, () => toasts);
  return (
    <div className="toasts" role="status">
      {current.map((toast) => (
        <p key={toast.id}>
          <Icon name="check" />
          {toast.message}
        </p>
      ))}
    </div>
  );
}
