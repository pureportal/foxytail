import { memo } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { DiscoverImageSize } from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { useCachedImage } from "./useCachedImage";

export const DiscoverImage = memo(function DiscoverImage({
  api,
  file,
  size,
  style,
}: {
  api: Api;
  file: string | null | undefined;
  size: DiscoverImageSize;
  style?: StyleProp<ImageStyle>;
}) {
  const identity = api.identity;
  const profile = identity?.profile_id ?? "";
  const permissions = identity?.permissions_version ?? "";
  const unlocked = identity?.unlocked ?? false;
  const image = useCachedImage(
    profile && file ? ["discover", profile, permissions, unlocked, size, file].join("|") : "",
    () => Media.discoverImage(size, file!, profile, permissions, unlocked),
  );
  if (!image.uri) return null;
  return (
    <Image
      accessible={false}
      source={{ uri: image.uri }}
      resizeMode="cover"
      resizeMethod="resize"
      onError={image.failed}
      style={style}
    />
  );
});
