import { useEffect, useState } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import type { Api } from "@foxytail/sdk";
import { loadDiscoverImage, type DiscoverImageSize } from "@foxytail/features";

export function DiscoverImage({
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
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    setSource(null);
    if (!file) return;
    let active = true;
    void loadDiscoverImage(api, size, file)
      .then((image) => {
        if (active) setSource(image);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, file, size]);
  return source ? (
    <Image accessible={false} source={{ uri: source }} resizeMode="cover" style={style} />
  ) : null;
}
