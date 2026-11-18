import { useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { loadAvatar, removeAvatar, uploadAvatar } from "@foxytail/features";
import { Icon } from "../Icon";
import { ViewerAvatar } from "../ViewerAvatar";

export function ProfilePhoto({
  api,
  name,
  account,
  run,
  onChange,
}: {
  api: Api;
  name: string;
  account?: { id: string; avatar?: string | null };
  run: (work: () => Promise<void>) => Promise<void>;
  onChange?: () => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [avatar, setAvatar] = useState<string | null>(account?.avatar ?? null);
  const [busy, setBusy] = useState(false);
  const accountId = account?.id;
  useEffect(() => {
    if (accountId) return;
    void run(async () => setAvatar(await loadAvatar(api)));
  }, [api, run, accountId]);
  const change = (work: () => Promise<string | null>) =>
    void run(async () => {
      setBusy(true);
      try {
        setAvatar(await work());
        await onChange?.();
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
              await removeAvatar(api, accountId);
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
          if (file) change(() => uploadAvatar(api, file, accountId));
        }}
      />
    </div>
  );
}
