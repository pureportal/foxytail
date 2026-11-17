import type { components } from "@foxytail/contracts";

type Account = components["schemas"]["Account"];

export type AccountType = "standard" | "adult" | "child";

export const accountTypes: [AccountType, string][] = [
  ["standard", "Standard"],
  ["adult", "Adult"],
  ["child", "Child"],
];

export function accountType(account: Account): AccountType {
  return account.child ? "child" : account.adult ? "adult" : "standard";
}

export function accountRoles({
  type,
  admin,
  birthYear,
  ratingOffset,
}: {
  type: AccountType;
  admin: boolean;
  birthYear: number;
  ratingOffset: number;
}) {
  const child = !admin && type === "child";
  return {
    adult: admin || type === "adult",
    child,
    admin,
    birth_year: child ? birthYear : null,
    rating_offset: child ? ratingOffset : 0,
  };
}

export function accountSummary(account: Account, own: boolean) {
  return [
    account.username !== account.name && account.username,
    account.admin && "Administrator",
    account.child ? `Child · ${account.allowed_age ?? 0}+` : account.adult && "Adult",
    own && "You",
  ]
    .filter(Boolean)
    .join(" · ");
}
