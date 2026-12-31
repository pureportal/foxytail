import { useState } from "react";
import { contrastIssues, contrastRatio, type Palette, type Theme } from "@foxytail/design";

const labels: Record<keyof Palette, string> = {
  background: "Background",
  surface: "Surface",
  raised: "Raised surface",
  text: "Text",
  muted: "Secondary text",
  accent: "Accent",
  border: "Control border",
  danger: "Error",
  success: "Success",
  warning: "Warning",
};

export function ThemeColors({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (theme: Theme) => boolean;
}) {
  const [draft, setDraft] = useState(theme);
  const issues = contrastIssues(draft.colors);
  const failing = new Set<keyof Palette>(
    issues.flatMap((issue) => [issue.foreground, issue.background]),
  );
  return (
    <form
      className="theme-colors"
      onSubmit={(event) => {
        event.preventDefault();
        onChange({ ...theme, name: draft.name.trim(), mode: draft.mode, colors: draft.colors });
      }}
    >
      <div className="appearance-options">
        <label>
          Theme name
          <input
            required
            maxLength={60}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          Color scheme
          <select
            value={draft.mode}
            onChange={(e) => setDraft({ ...draft, mode: e.target.value as Theme["mode"] })}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
      </div>
      <div className="theme-color-grid">
        {(Object.keys(labels) as (keyof Palette)[]).map((key) => (
          <label
            key={key}
            className="theme-color-field"
            data-invalid={failing.has(key) || undefined}
          >
            <span>{labels[key]}</span>
            <code aria-hidden="true">{draft.colors[key]}</code>
            <input
              type="color"
              value={draft.colors[key]}
              onChange={(event) =>
                setDraft({ ...draft, colors: { ...draft.colors, [key]: event.target.value } })
              }
            />
          </label>
        ))}
      </div>
      <div className="form-actions">
        <button type="submit" disabled={issues.length > 0 || !draft.name.trim()}>
          Apply colors
        </button>
        {issues.length > 0 && (
          <span role="alert">
            {issues[0]!.foreground} on {issues[0]!.background} is{" "}
            {contrastRatio(
              draft.colors[issues[0]!.foreground],
              draft.colors[issues[0]!.background],
            ).toFixed(1)}
            :1. Use at least 4.5:1.
          </span>
        )}
      </div>
    </form>
  );
}
