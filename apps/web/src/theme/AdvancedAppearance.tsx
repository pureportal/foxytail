import { useId, useRef, useState } from "react";
import {
  defaultTheme,
  parseTheme,
  posterRatings,
  serializeTheme,
  themeRanges,
  type Theme,
} from "@foxytail/design";
import { ratingGroupLabels, ratingSourceLabel, type RatingGroup } from "@foxytail/features";
import { invoke, isWindows } from "../native";
import { ThemeColors } from "./ThemeColors";

type Amount = keyof typeof themeRanges;

const amounts: readonly [Amount, string, string][] = [
  ["scale", "Text size", "%"],
  ["spacing", "Spacing", "%"],
  ["radius", "Corner radius", " px"],
  ["posterWidth", "Poster width", " px"],
];

function amountOf(theme: Theme, key: Amount) {
  return key === "scale" ? theme.typography.scale : theme.layout[key];
}

function withAmount(theme: Theme, key: Amount, value: number): Theme {
  return key === "scale"
    ? { ...theme, typography: { ...theme.typography, scale: value } }
    : { ...theme, layout: { ...theme.layout, [key]: value } };
}

export function AdvancedAppearance({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (theme: Theme) => boolean;
}) {
  const file = useRef<HTMLInputElement>(null);
  const sliderId = useId();
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(false);
  async function importTheme(selected: File | undefined) {
    if (!selected) return;
    try {
      if (selected.size > 16384) throw new Error("Theme is too large. Use a file under 16 KB.");
      if (onChange(parseTheme(await selected.text()))) setFileError("");
    } catch (error) {
      setFileError(
        error instanceof Error ? error.message : "Theme could not be read. Choose another file.",
      );
    }
  }
  async function exportTheme() {
    setFileError("");
    setBusy(true);
    try {
      const contents = serializeTheme(theme);
      const fileName = `${theme.name.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}.foxytail.json`;
      if (isWindows()) await invoke("export_theme", { contents, fileName });
      else {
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
      setBusy(false);
    }
  }
  return (
    <details className="appearance-advanced">
      <summary>Advanced</summary>
      <div className="appearance-advanced-body">
        <div className="appearance-sliders">
          {amounts.map(([key, label, unit]) => {
            const range = themeRanges[key];
            const value = amountOf(theme, key);
            return (
              <label key={key} className="appearance-slider" htmlFor={`${sliderId}-${key}`}>
                <span>
                  {label}
                  <output>
                    {value}
                    {unit}
                  </output>
                </span>
                <input
                  id={`${sliderId}-${key}`}
                  type="range"
                  min={range.min}
                  max={range.max}
                  step={range.step}
                  value={value}
                  onChange={(event) => onChange(withAmount(theme, key, Number(event.target.value)))}
                />
              </label>
            );
          })}
        </div>
        <label className="appearance-rating-source">
          Poster rating
          <select
            value={theme.layout.rating}
            onChange={(event) =>
              onChange({
                ...theme,
                layout: {
                  ...theme.layout,
                  rating: event.target.value as Theme["layout"]["rating"],
                },
              })
            }
          >
            {posterRatings.map((rating) => (
              <option key={rating} value={rating}>
                {rating === "off"
                  ? "Off"
                  : (ratingGroupLabels[rating as RatingGroup] ?? ratingSourceLabel(rating))}
              </option>
            ))}
          </select>
        </label>
        <ThemeColors
          key={JSON.stringify([theme.name, theme.mode, theme.colors])}
          theme={theme}
          onChange={onChange}
        />
        {fileError && (
          <p className="form-error" role="alert">
            {fileError}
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
          <button type="button" disabled={busy} onClick={() => void exportTheme()}>
            Export theme
          </button>
          <button
            type="button"
            onClick={() => {
              if (onChange(defaultTheme)) setFileError("");
            }}
          >
            Reset appearance
          </button>
        </div>
      </div>
    </details>
  );
}
