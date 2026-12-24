import { useEffect } from "react";
import type { Screen } from "./routes";

export function ScreenTitle({ screen }: { screen: Screen }) {
  useEffect(() => {
    document.title = screen === "Home" ? "Foxytail" : `${screen} · Foxytail`;
  }, [screen]);
  return null;
}
