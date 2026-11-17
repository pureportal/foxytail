import { useEffect, useState } from "react";
import { View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { loadAvatar, removeAvatar, uploadAvatar } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import { ViewerAvatar } from "./ViewerAvatar";
import { useDocumentPicking } from "./useDocumentPicking";
import Media from "./specs/NativeMedia";

export function ProfilePhoto({
  api,
  name,
  run,
}: {
  api: Api;
  name: string;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const picking = useDocumentPicking();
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
    <View style={[styles.row, { gap: 12 }]}>
      <ViewerAvatar name={name} avatar={avatar} size={72} />
      {picking && (
        <Button
          icon="edit"
          title={avatar ? "Change photo" : "Add photo"}
          disabled={busy}
          action={() =>
            change(async () => {
              const image = await Media.pickImage();
              if (!image) return avatar;
              return uploadAvatar(api, await (await fetch(image)).blob());
            })
          }
        />
      )}
      {avatar && (
        <Button
          icon="trash"
          title="Remove photo"
          disabled={busy}
          action={() =>
            change(async () => {
              await removeAvatar(api);
              return null;
            })
          }
        />
      )}
    </View>
  );
}
