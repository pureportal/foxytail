import type { ReactNode } from "react";
import { AuthKit } from "../auth/AuthKit";
import "./account-panel.css";

export function AccountPanel({ children }: { children: ReactNode }) {
  return (
    <div className="account-panel">
      <AuthKit locale="en">{children}</AuthKit>
    </div>
  );
}
