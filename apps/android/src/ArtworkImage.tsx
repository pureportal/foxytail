import { memo } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";
import Media from "./specs/NativeMedia";
import { useCachedImage } from "./useCachedImage";

export const artworkFill = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  width: "auto",
  height: "auto",
} as const;

export const ArtworkImage = memo(function ArtworkImage({
  api,
  artwork,
  variant = "poster",
  style,
}: {
  api: Api;
  artwork: ArtworkRef;
  variant?: "poster" | "backdrop";
  style?: StyleProp<ImageStyle>;
}) {
  const identity = api.identity;
  const fingerprint = variant === "backdrop" ? artwork.backdrop_fingerprint : artwork.fingerprint;
  const profile = identity?.profile_id ?? "";
  const permissions = identity?.permissions_version ?? "";
  const unlocked = identity?.unlocked ?? false;
  const image = useCachedImage(
    profile && fingerprint
      ? [
          "artwork",
          profile,
          permissions,
          unlocked,
          artwork.kind,
          artwork.id,
          variant,
          fingerprint,
        ].join("|")
      : "",
    () =>
      Media.artwork(
        artwork.kind,
        artwork.id,
        variant === "backdrop",
        fingerprint!,
        profile,
        permissions,
        unlocked,
      ),
  );
  if (!image.uri) return null;
  return (
    <Image
      accessible={false}
      source={{ uri: image.uri }}
      resizeMode="cover"
      resizeMethod="resize"
      onError={image.failed}
      style={[{ width: "100%", height: 200 }, style]}
    />
  );
});
