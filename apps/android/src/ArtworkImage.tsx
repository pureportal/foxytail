import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import { Artwork } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";

export const artworkFill = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  width: "auto",
  height: "auto",
} as const;

export function ArtworkImage({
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
  const model = useMemo(() => new Artwork(api), [api]);
  const { image } = useSyncExternalStore(model.subscribe, model.getSnapshot);
  useEffect(() => {
    void model.load(artwork, variant);
    return () => model.clear();
  }, [model, artwork, variant]);
  return image &&
    image.fingerprint ===
      (variant === "backdrop" ? artwork.backdrop_fingerprint : artwork.fingerprint) ? (
    <Image
      accessible={false}
      source={{ uri: image.data_url }}
      resizeMode="cover"
      style={[{ width: "100%", height: 200 }, style]}
    />
  ) : null;
}
