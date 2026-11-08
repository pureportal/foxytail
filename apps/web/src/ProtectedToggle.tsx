import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { Icon } from "./Icon";

export function ProtectedToggle({
  api,
  unlocked,
  hide,
  unlock,
}: {
  api: Api;
  unlocked: boolean;
  hide: () => void;
  unlock: () => void;
}) {
  const [remaining, setRemaining] = useState(() => api.unlockRemainingMillis());
  useEffect(() => {
    if (!unlocked) return;
    const update = () => setRemaining(api.unlockRemainingMillis());
    update();
    const timer = setInterval(update, 15000);
    return () => clearInterval(timer);
  }, [api, unlocked]);
  const label = unlocked ? "Hide protected libraries" : "Unlock protected libraries";
  return (
    <button
      className={unlocked ? "button-with-icon" : "icon-button"}
      aria-label={label}
      title={label}
      data-unlocked={unlocked || undefined}
      aria-haspopup={unlocked ? undefined : "dialog"}
      onClick={unlocked ? hide : unlock}
    >
      <Icon name={unlocked ? "unlock" : "lock"} />
      {unlocked && (
        <span className="app-action-label" aria-hidden="true">
          {Math.max(1, Math.ceil(remaining / 60000))} min
        </span>
      )}
    </button>
  );
}
