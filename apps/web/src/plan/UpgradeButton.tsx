import { openPlan } from "./usePlan";

export function UpgradeButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={openPlan}>
      Upgrade
    </button>
  );
}
