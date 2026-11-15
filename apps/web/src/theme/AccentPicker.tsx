import { useState } from "react";
import { accentChoices, contrastIssues, type Theme } from "@foxytail/design";

export function AccentPicker({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (theme: Theme) => void;
}) {
  const [rejected, setRejected] = useState("");
  const choices = accentChoices(theme.colors);
  const choose = (accent: string) => {
    const colors = { ...theme.colors, accent };
    const issue = contrastIssues(colors).find((entry) => entry.foreground === "accent");
    if (issue) {
      setRejected(
        `This accent is hard to read on the ${issue.background}. Choose a ${theme.mode === "dark" ? "lighter" : "darker"} color.`,
      );
      return;
    }
    setRejected("");
    onChange({ ...theme, colors });
  };
  return (
    <div className="appearance-field">
      <span className="appearance-label">Accent</span>
      <div className="accent-swatches" role="group" aria-label="Accent">
        {choices.map((accent) => (
          <button
            key={accent}
            type="button"
            className="accent-swatch"
            aria-label={accent}
            aria-pressed={theme.colors.accent === accent}
            style={{ background: accent }}
            onClick={() => choose(accent)}
          />
        ))}
        <label className="accent-swatch accent-custom" title="Custom accent">
          <input
            type="color"
            aria-label="Custom accent"
            value={theme.colors.accent}
            onChange={(event) => choose(event.target.value)}
          />
        </label>
      </div>
      {rejected && (
        <p className="form-error" role="alert">
          {rejected}
        </p>
      )}
    </div>
  );
}
