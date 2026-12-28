import { useEffect } from "react";
import { serverVersion } from "@foxytail/sdk";
import { version } from "../package.json";

const checkInterval = 5 * 60_000;
const reloadedFor = "foxytail.reloaded-for";

export function useCurrentRelease(idle: boolean) {
  useEffect(() => {
    if (!idle) return;
    let active = true;
    async function check() {
      let current: string | null;
      try {
        current = await serverVersion(window.location.origin);
      } catch {
        return;
      }
      if (
        !active ||
        current === null ||
        current === version ||
        sessionStorage.getItem(reloadedFor) === current ||
        document.querySelector('dialog[open], [data-unsaved="true"]')
      )
        return;
      sessionStorage.setItem(reloadedFor, current);
      window.location.reload();
    }
    const returned = () => {
      if (document.visibilityState === "visible") void check();
    };
    const timer = setInterval(() => {
      if (document.visibilityState === "hidden") void check();
    }, checkInterval);
    document.addEventListener("visibilitychange", returned);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", returned);
    };
  }, [idle]);
}
