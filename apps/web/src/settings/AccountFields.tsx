import { useState } from "react";
import type { components } from "@foxytail/contracts";
import {
  accountRole,
  accountRoleOptions,
  accountRoles,
  allowedAge,
  canLowerRating,
  canRaiseRating,
  childAge,
  type AccountRole,
} from "@foxytail/features";
import { Icon } from "../Icon";
import "../chips.css";

type Account = components["schemas"]["Account"];

export function formRoles(data: FormData) {
  return accountRoles({
    role: data.get("role") as AccountRole,
    birthYear: Number(data.get("birth_year")),
    ratingOffset: Number(data.get("rating_offset")),
  });
}

export function PasswordField({ minLength }: { minLength: number | null }) {
  return (
    <label>
      Password
      <input
        name="password"
        type="password"
        minLength={minLength ?? undefined}
        maxLength={1024}
        required
        autoComplete="new-password"
      />
    </label>
  );
}

export function IdentityFields({ account }: { account?: Account }) {
  return (
    <div className="row">
      <label>
        Name
        <input
          name="name"
          required={account !== undefined}
          maxLength={64}
          defaultValue={account?.name}
          autoComplete="off"
        />
      </label>
      <label>
        Username
        <input
          name="username"
          required
          maxLength={64}
          defaultValue={account?.username}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
    </div>
  );
}

function ChildFields({ account }: { account?: Account }) {
  const currentYear = new Date().getFullYear();
  const [birthYear, setBirthYear] = useState(account?.birth_year ?? currentYear - 8);
  const [offset, setOffset] = useState(account?.rating_offset ?? 0);
  const valid = birthYear >= 1900 && birthYear <= currentYear;
  return (
    <div className="row">
      <label>
        Birth year
        <input
          name="birth_year"
          type="number"
          min={1900}
          max={currentYear}
          required
          value={birthYear}
          onChange={(event) => setBirthYear(Number(event.target.value))}
        />
      </label>
      <input type="hidden" name="rating_offset" value={offset} />
      {valid && (
        <div className="age-rating" role="group" aria-label="Allowed ratings">
          <span>Allowed ratings</span>
          <div className="age-rating-stepper">
            <button
              type="button"
              className="icon-button"
              aria-label="Lower"
              disabled={!canLowerRating(birthYear, offset)}
              onClick={() => setOffset(offset - 1)}
            >
              <Icon name="minus" />
            </button>
            <output>{allowedAge(birthYear, offset)}+</output>
            <button
              type="button"
              className="icon-button"
              aria-label="Raise"
              disabled={!canRaiseRating(birthYear, offset)}
              onClick={() => setOffset(offset + 1)}
            >
              <Icon name="plus" />
            </button>
            {offset !== 0 && (
              <button type="button" onClick={() => setOffset(0)}>
                Match age {childAge(birthYear)}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RoleFields({ account }: { account?: Account }) {
  const [role, setRole] = useState<AccountRole>(account ? accountRole(account) : "standard");
  return (
    <>
      <fieldset className="chips">
        <legend>Role</legend>
        <div>
          {accountRoleOptions.map(([value, label]) => (
            <label key={value} className="chip">
              <input
                type="radio"
                name="role"
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {role === "child" && <ChildFields account={account} />}
    </>
  );
}
