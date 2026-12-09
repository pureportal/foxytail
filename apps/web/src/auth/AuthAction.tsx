import { AuthActionPage } from "@pureportal/auth-react";
import { AuthKit } from "./AuthKit";

export function AuthAction() {
  return (
    <main id="main-content" className="connection-page auth-page" tabIndex={-1}>
      <AuthKit>
        <AuthActionPage
          signInUrl="/"
          securityUrl="/settings/account"
          onSignedIn={(destination) => window.location.assign(destination)}
        />
      </AuthKit>
    </main>
  );
}
