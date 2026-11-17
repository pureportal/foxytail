import { useEffect, useState } from "react";
import Media from "./specs/NativeMedia";

let availability: Promise<boolean> | null = null;

export function useDocumentPicking() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    availability ??= Media.canPickDocuments();
    availability.then(
      (value) => active && setAvailable(value),
      () => active && setAvailable(false),
    );
    return () => {
      active = false;
    };
  }, []);
  return available;
}
