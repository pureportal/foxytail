import { useRef, useState, type CSSProperties } from "react";
import { defaultTheme, parseTheme, serializeTheme, themes, type Theme } from "@foxytail/design";
import { useTheme } from "./ThemeProvider";
import { ThemeColors } from "./ThemeColors";
import { invoke, isWindows } from "../native";
import "./appearance.css";

export function Appearance() {
  const { theme, update, error } = useTheme();
  const file = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState("");
  const [exporting, setExporting] = useState(false);
  function layout(change: Partial<Theme["layout"]>) {
    update({ ...theme, layout: { ...theme.layout, ...change } });
  }
  async function importTheme(selected: File | undefined) {
    if (!selected) return;
    try {
      if (selected.size > 16384) throw new Error("Theme is too large. Use a file under 16 KB.");
      const imported = parseTheme(await selected.text());
      update(imported);
      setFileError("");
    } catch (error) {
      setFileError(
        error instanceof Error ? error.message : "Theme could not be read. Choose another file.",
      );
    }
  }
  async function exportTheme() {
    setFileError("");
    setExporting(true);
    try {
      const contents = serializeTheme(theme);
      const fileName = `${theme.name.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}.foxytail.json`;
      if (isWindows()) {
        await invoke("export_theme", { contents, fileName });
      } else {
        const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      setFileError(
        typeof error === "string"
          ? error
          : error instanceof Error
            ? error.message
            : "Theme could not be exported. Try again.",
      );
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="appearance">
      <fieldset className="theme-presets">
        <legend>Theme</legend>
        <div className="theme-preset-grid">
          {themes.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className="theme-preset"
              aria-pressed={
                theme.name === preset.name &&
                theme.mode === preset.mode &&
                JSON.stringify(theme.colors) === JSON.stringify(preset.colors)
              }
              onClick={() => update({ ...preset, layout: theme.layout })}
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
                  } as CSSProperties
                }
              >
                <span className="theme-sample-nav" />
                <span className="theme-sample-posters">
                  <i />
                  <i />
                  <i />
                </span>
              </span>
              <span>{preset.name}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="appearance-options">
        <label>
          Navigation
          <select
            value={theme.layout.navigation}
            onChange={(e) =>
              layout({ navigation: e.target.value as Theme["layout"]["navigation"] })
            }
          >
            <option value="sidebar">Sidebar</option>
            <option value="top">Top bar</option>
          </select>
        </label>
        <label>
          Density
          <select
            value={theme.layout.density}
            onChange={(e) => layout({ density: e.target.value as Theme["layout"]["density"] })}
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </label>
        <label>
          Poster size
          <select
            value={theme.layout.posters}
            onChange={(e) => layout({ posters: e.target.value as Theme["layout"]["posters"] })}
          >
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </label>
        <label>
          Corners
          <select
            value={theme.layout.corners}
            onChange={(e) => layout({ corners: e.target.value as Theme["layout"]["corners"] })}
          >
            <option value="soft">Soft</option>
            <option value="square">Square</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={theme.layout.backdrops}
            onChange={(e) => layout({ backdrops: e.target.checked })}
          />
          Show backdrops
        </label>
        <label>
          <input
            type="checkbox"
            checked={theme.layout.motion === "reduced"}
            onChange={(e) => layout({ motion: e.target.checked ? "reduced" : "system" })}
          />
          Reduce motion
        </label>
      </div>
      <ThemeColors key={JSON.stringify([theme.name, theme.mode, theme.colors])} />
      {(error || fileError) && (
        <p className="form-error" role="alert">
          {fileError || error}
        </p>
      )}
      <div className="appearance-actions">
        <input
          ref={file}
          className="theme-file"
          type="file"
          aria-label="Import theme"
          accept=".json,application/json"
          onChange={(event) => {
            void importTheme(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <button type="button" onClick={() => file.current?.click()}>
          Import theme
        </button>
        <button type="button" disabled={exporting} onClick={() => void exportTheme()}>
          Export theme
        </button>
        <button
          type="button"
          onClick={() => {
            update(defaultTheme);
            setFileError("");
          }}
        >
          Reset appearance
        </button>
      </div>
    </div>
  );
}
