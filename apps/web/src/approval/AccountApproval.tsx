import { useEffect, useEffectEvent, useState, type ComponentProps } from "react";
import { StepUpDialog } from "@pureportal/auth-react";
import type { Identity } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { authClient, AuthKit } from "../auth/AuthKit";

type StepUp = Pick<ComponentProps<typeof StepUpDialog>, "methods" | "email">;

async function loadStepUp(): Promise<StepUp> {
  const [{ methods }, security] = await Promise.all([authClient.config(), authClient.security()]);
  const { email } = security.user;
  const hasPasskey = security.passkeys.length > 0;
  const needsPasskey = hasPasskey && !security.totp && security.recoveryCodesLeft === 0;
  return {
    methods: {
      passkey: methods.passkey && hasPasskey,
      password: !needsPasskey && methods.password && security.password,
      email: !needsPasskey && methods.email && email !== null,
    },
    email,
  };
}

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
    void loadStepUp().then(
      (loaded) => active && setStepUp(loaded),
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
