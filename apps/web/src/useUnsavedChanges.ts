import { useEffect } from "react";
import { useConfirm } from "./Confirmation";

export function useUnsavedChanges() {
  const confirm = useConfirm();
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (document.querySelector('[data-unsaved="true"]')) event.preventDefault();
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);
  return async () =>
    !document.querySelector('[data-unsaved="true"]') ||
    (await confirm("Your unsaved changes will be discarded.", "Discard changes"));
}
