import { AuthActionPage } from "@pureportal/auth-react";
import { AuthKit, legal } from "./AuthKit";

export function AuthAction() {
  return (
    <main id="main-content" className="connection-page auth-page" tabIndex={-1}>
      <AuthKit>
        <AuthActionPage
          signInUrl="/"
          securityUrl="/settings/account"
          legal={legal}
          onSignedIn={() => {}}
        />
      </AuthKit>
    </main>
  );
}
