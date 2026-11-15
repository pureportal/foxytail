import type { CSSProperties } from "react";
import { themes, type Theme } from "@foxytail/design";

function sameColors(first: Theme, second: Theme) {
  return (
    first.mode === second.mode && JSON.stringify(first.colors) === JSON.stringify(second.colors)
  );
}

export function ThemePresets({
  theme,
  onChoose,
}: {
  theme: Theme;
  onChoose: (theme: Theme) => void;
}) {
  return (
    <div className="theme-preset-grid">
      {themes.map((preset) => (
        <button
          key={preset.name}
          type="button"
          className="theme-preset"
          aria-pressed={sameColors(theme, preset)}
          onClick={() =>
            onChoose({
              ...theme,
              name: preset.name,
              mode: preset.mode,
              colors: preset.colors,
            })
          }
        >
          <span
            className="theme-sample"
            aria-hidden="true"
            style={
              {
                "--sample-bg": preset.colors.background,
                "--sample-surface": preset.colors.surface,
                "--sample-accent": preset.colors.accent,
                "--sample-raised": preset.colors.raised,
                "--sample-text": preset.colors.text,
              } as CSSProperties
            }
          >
            <span className="theme-sample-nav" />
            <span className="theme-sample-body">
              <span className="theme-sample-line" />
              <span className="theme-sample-posters">
                <i />
                <i />
                <i />
              </span>
            </span>
          </span>
          <span>{preset.name}</span>
        </button>
      ))}
    </div>
  );
}
