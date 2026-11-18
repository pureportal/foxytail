import type { components } from "@foxytail/contracts";

type Account = components["schemas"]["Account"];

export type AccountRole = "standard" | "adult" | "child" | "admin";

export const accountRoleOptions: [AccountRole, string][] = [
  ["standard", "Standard"],
  ["adult", "Adult"],
  ["child", "Child"],
  ["admin", "Administrator"],
];

export function accountRole(account: Account): AccountRole {
  return account.admin ? "admin" : account.child ? "child" : account.adult ? "adult" : "standard";
}

export function accountRoles({
  role,
  birthYear,
  ratingOffset,
}: {
  role: AccountRole;
  birthYear: number;
  ratingOffset: number;
}) {
  const child = role === "child";
  return {
    admin: role === "admin",
    adult: role === "admin" || role === "adult",
    child,
    birth_year: child ? birthYear : null,
    rating_offset: child ? ratingOffset : 0,
  };
}

export function accountRoleLabel(account: Account) {
  const role = accountRole(account);
  if (role === "child") return `Child · ${account.allowed_age ?? 0}+`;
  return accountRoleOptions.find(([value]) => value === role)![1];
}

export function accountSummary(account: Account, own: boolean) {
  return [`@${account.username}`, accountRoleLabel(account), own && "You"]
    .filter(Boolean)
    .join(" · ");
}
