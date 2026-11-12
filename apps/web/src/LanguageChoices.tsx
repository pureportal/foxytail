import type { RequestLanguage } from "@foxytail/features";
import "./chips.css";

export function LanguageChoices({
  choices,
  chosen,
  disabled,
  onChange,
}: {
  choices: readonly RequestLanguage[];
  chosen: readonly string[];
  disabled?: boolean;
  onChange: (languages: string[]) => void;
}) {
  return (
    <fieldset className="chips" disabled={disabled}>
      <legend>Languages</legend>
      <div>
        {choices.map((choice) => (
          <label key={choice.code} className="chip">
            <input
              type="checkbox"
              checked={choice.held || chosen.includes(choice.code)}
              disabled={choice.held}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...chosen, choice.code]
                    : chosen.filter((code) => code !== choice.code),
                )
              }
            />
            <span>{choice.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
