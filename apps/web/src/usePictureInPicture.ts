import { useEffect, useState, type RefObject } from "react";

export function usePictureInPicture(element: RefObject<HTMLMediaElement | null>) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const media = element.current;
    if (!media) return;
    const enter = () => setActive(true);
    const leave = () => setActive(false);
    media.addEventListener("enterpictureinpicture", enter);
    media.addEventListener("leavepictureinpicture", leave);
    return () => {
      media.removeEventListener("enterpictureinpicture", enter);
      media.removeEventListener("leavepictureinpicture", leave);
    };
  }, [element]);
  return active;
}
