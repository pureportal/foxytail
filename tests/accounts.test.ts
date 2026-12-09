import assert from "node:assert/strict";
import test from "node:test";
import type { components } from "@foxytail/contracts";
import { accountRole, accountRoles, accountSummary } from "../packages/features/src/accounts.ts";

type Account = components["schemas"]["Account"];

const account: Account = {
  id: "account",
  email: "mia@example.com",
  name: "Mia",
  sign_in: true,
  admin: false,
  adult: false,
  child: true,
  pin: false,
  birth_year: 2016,
  rating_offset: 0,
  allowed_age: 6,
  avatar: null,
};

test("roles keep children and administrators apart", () => {
  assert.deepEqual(accountRoles({ role: "child", birthYear: 2016, ratingOffset: 1 }), {
    admin: false,
    adult: false,
    child: true,
    birth_year: 2016,
    rating_offset: 1,
  });
  assert.deepEqual(accountRoles({ role: "admin", birthYear: 2016, ratingOffset: 1 }), {
    admin: true,
    adult: true,
    child: false,
    birth_year: null,
    rating_offset: 0,
  });
  assert.equal(accountRole(account), "child");
  assert.equal(accountRole({ ...account, admin: true, adult: true, child: false }), "admin");
});

test("account summary shows email, role and ownership", () => {
  assert.equal(accountSummary(account, false), "mia@example.com · Child · 6+");
  assert.equal(
    accountSummary({ ...account, admin: true, adult: true, child: false }, true),
    "mia@example.com · Administrator · You",
  );
});
