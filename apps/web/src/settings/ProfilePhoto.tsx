import { useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { loadAvatar, removeAvatar, uploadAvatar } from "@foxytail/features";
import { Icon } from "../Icon";
import { ViewerAvatar } from "../ViewerAvatar";

export function ProfilePhoto({
  api,
  name,
  run,
}: {
  api: Api;
  name: string;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void run(async () => setAvatar(await loadAvatar(api)));
  }, [api, run]);
  const change = (work: () => Promise<string | null>) =>
    void run(async () => {
      setBusy(true);
      try {
        setAvatar(await work());
      } finally {
        setBusy(false);
      }
    });
  return (
    <div className="profile-photo">
      <ViewerAvatar name={name} avatar={avatar} />
      <button
        type="button"
        className="button-with-icon"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <Icon name="edit" />
        {avatar ? "Change photo" : "Add photo"}
      </button>
      {avatar && (
        <button
          type="button"
          className="button-with-icon"
          disabled={busy}
          onClick={() =>
            change(async () => {
              await removeAvatar(api);
              return null;
            })
          }
        >
          <Icon name="trash" />
          Remove photo
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        aria-label="Profile photo"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) change(() => uploadAvatar(api, file));
        }}
      />
    </div>
  );
}
