import { useEffect, useEffectEvent, useState, type ComponentProps } from "react";
import { StepUpDialog } from "@pureportal/auth-react";
import type { Identity } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { authClient, AuthKit } from "../auth/AuthKit";

type StepUp = Pick<ComponentProps<typeof StepUpDialog>, "methods" | "email">;

export function AccountApproval({
  api,
  onApproved,
  onCancel,
  onFailed,
}: {
  api: Api;
  onApproved: (identity: Identity) => void;
  onCancel: () => void;
  onFailed: (error: unknown) => void;
}) {
  const [stepUp, setStepUp] = useState<StepUp | null>(null);
  const failed = useEffectEvent(onFailed);
  useEffect(() => {
    let active = true;
    void Promise.all([authClient.config(), authClient.session()]).then(
      ([config, session]) =>
        active && setStepUp({ methods: config.methods, email: session.user?.email ?? null }),
      (error: unknown) => active && failed(error),
    );
    return () => {
      active = false;
    };
  }, []);
  if (!stepUp) return null;
  return (
    <AuthKit locale="en">
      <StepUpDialog
        {...stepUp}
        onCancel={onCancel}
        onVerified={() => void api.restore().then(onApproved, onFailed)}
      />
    </AuthKit>
  );
}
