import { lazy, Suspense, useEffect, useState } from "react";
import type { Identity } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { isWindows } from "../native";

const AccountApproval = lazy(() =>
  import("./AccountApproval").then(({ AccountApproval }) => ({ default: AccountApproval })),
);
const PinApproval = lazy(() =>
  import("./PinApproval").then(({ PinApproval }) => ({ default: PinApproval })),
);

interface PendingApproval {
  settle: (approved: boolean) => void;
  fail: (error: unknown) => void;
}

export function ApprovalPrompt({
  api,
  identity,
  onIdentity,
}: {
  api: Api;
  identity: Identity;
  onIdentity: (identity: Identity) => void;
}) {
  const [pending, setPending] = useState<PendingApproval | null>(null);
  useEffect(() => {
    let latest: PendingApproval | null = null;
    const release = api.promptForApproval(
      () =>
        new Promise((settle, fail) => {
          latest = { settle, fail };
          setPending(latest);
        }),
    );
    return () => {
      release();
      latest?.settle(false);
      setPending(null);
    };
  }, [api]);
  if (!pending) return null;
  const approve = (approved: Identity) => {
    onIdentity(approved);
    setPending(null);
    pending.settle(true);
  };
  const cancel = () => {
    setPending(null);
    pending.settle(false);
  };
  return (
    <Suspense fallback={null}>
      {isWindows() ? (
        <PinApproval api={api} identity={identity} onApproved={approve} onCancel={cancel} />
      ) : (
        <AccountApproval
          api={api}
          onApproved={approve}
          onCancel={cancel}
          onFailed={(error) => {
            setPending(null);
            pending.fail(error);
          }}
        />
      )}
    </Suspense>
  );
}
