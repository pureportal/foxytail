import { useState } from "react";
import { parseTheme, type Palette } from "@foxytail/design";
import { useTheme } from "./ThemeProvider";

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

export function ThemeColors() {
  const { theme, update } = useTheme();
  const [draft, setDraft] = useState(theme);
  const [error, setError] = useState("");
  return (
    <details className="theme-colors">
      <summary>Custom colors</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          try {
            const next = parseTheme(JSON.stringify({ ...draft, layout: theme.layout }));
            if (update(next)) setError("");
          } catch (error) {
            setError(
              error instanceof Error ? error.message : "Check the theme colors and try again.",
            );
          }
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
              onChange={(e) => setDraft({ ...draft, mode: e.target.value as "dark" | "light" })}
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
        </div>
        <div className="theme-color-grid">
          {(Object.keys(labels) as (keyof Palette)[]).map((key) => (
            <label key={key} className="theme-color-field">
              <span>{labels[key]}</span>
              <input
                type="color"
                value={draft.colors[key]}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    colors: { ...draft.colors, [key]: event.target.value },
                  })
                }
              />
            </label>
          ))}
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit">Apply colors</button>
      </form>
    </details>
  );
}
