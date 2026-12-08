import { Button } from "../controls";
import { openPlan } from "./usePlan";

export function UpgradeButton({ label }: { label?: string }) {
  return <Button primary title="Upgrade" label={label} action={openPlan} />;
}
