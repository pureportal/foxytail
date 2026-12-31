import { useEffect, useState } from "react";
import { View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { loadAvatar, removeAvatar, uploadAvatar } from "@foxytail/features";
import { Button, IconButton, useStyles } from "./controls";
import { ViewerAvatar } from "./ViewerAvatar";
import { useDocumentPicking } from "./useDocumentPicking";
import Media from "./specs/NativeMedia";

const photoLabels = ["Change photo", "Add photo"];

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
  const styles = useStyles();
  const picking = useDocumentPicking();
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
    <View style={[styles.row, { gap: 12 }]}>
      <ViewerAvatar name={name} avatar={avatar} size={72} />
      {picking && (
        <Button
          icon="edit"
          title={avatar ? "Change photo" : "Add photo"}
          alternatives={photoLabels}
          disabled={busy}
          action={() =>
            change(async () => {
              const image = await Media.pickImage();
              if (!image) return avatar;
              return uploadAvatar(api, await (await fetch(image)).blob(), accountId);
            })
          }
        />
      )}
      {avatar && (
        <IconButton
          icon="trash"
          label="Remove photo"
          disabled={busy}
          action={() =>
            change(async () => {
              await removeAvatar(api, accountId);
              return null;
            })
          }
        />
      )}
    </View>
  );
}
