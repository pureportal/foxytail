import { useEffect, useRef, type ReactNode } from "react";
import type { BookReader } from "@foxytail/contracts";
import { Icon } from "../Icon";
import type { ReaderPreferences } from "./preferences";
import { readerThemes } from "./themes";

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, ReactNode]>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="reader-setting">
      <legend>{label}</legend>
      <div className="segmented">
        {options.map(([option, text]) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Stepper({
  label,
  value,
  text,
  minimum,
  maximum,
  step,
  onChange,
}: {
  label: string;
  value: number;
  text: string;
  minimum: number;
  maximum: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const round = (next: number) => Math.round(next * 100) / 100;
  return (
    <fieldset className="reader-setting">
      <legend>{label}</legend>
      <div className="reader-stepper">
        <button
          type="button"
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= minimum}
          onClick={() => onChange(round(Math.max(minimum, value - step)))}
        >
          <Icon name="minimize" />
        </button>
        <output>{text}</output>
        <button
          type="button"
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={value >= maximum}
          onClick={() => onChange(round(Math.min(maximum, value + step)))}
        >
          <Icon name="plus" />
        </button>
      </div>
    </fieldset>
  );
}

export function ReaderSettings({
  reader,
  preferences,
  direction,
  onChange,
  onDirection,
  onClose,
}: {
  reader: BookReader;
  preferences: ReaderPreferences;
  direction: "ltr" | "rtl";
  onChange: (change: Partial<ReaderPreferences>) => void;
  onDirection: (direction: "ltr" | "rtl") => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("[aria-pressed='true'], button")?.focus();
  }, []);
  return (
    <aside ref={panel} className="reader-panel reader-settings" aria-label="Reading settings">
      <header>
        <h2>Reading settings</h2>
        <button type="button" className="reader-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <fieldset className="reader-setting">
        <legend>Theme</legend>
        <div className="reader-themes">
          {Object.entries(readerThemes).map(([name, theme]) => (
            <button
              key={name}
              type="button"
              aria-pressed={preferences.theme === name}
              style={{ background: theme.background, color: theme.color }}
              onClick={() => onChange({ theme: name as ReaderPreferences["theme"] })}
            >
              <span aria-hidden="true">Aa</span>
              {theme.label}
            </button>
          ))}
        </div>
      </fieldset>
      {reader === "reflowable" && (
        <>
          <Choice
            label="Font"
            value={preferences.font}
            options={[
              ["publisher", "Original"],
              ["serif", <span style={{ fontFamily: "Georgia, serif" }}>Serif</span>],
              ["sans", <span style={{ fontFamily: "system-ui, sans-serif" }}>Sans</span>],
            ]}
            onChange={(font) => onChange({ font })}
          />
          <Stepper
            label="Text size"
            value={preferences.size}
            text={`${preferences.size}%`}
            minimum={70}
            maximum={220}
            step={10}
            onChange={(size) => onChange({ size })}
          />
          <Stepper
            label="Line spacing"
            value={preferences.spacing}
            text={preferences.spacing.toFixed(1)}
            minimum={1.1}
            maximum={2.2}
            step={0.1}
            onChange={(spacing) => onChange({ spacing })}
          />
          <Choice
            label="Margins"
            value={preferences.margins}
            options={[
              ["narrow", "Narrow"],
              ["normal", "Normal"],
              ["wide", "Wide"],
            ]}
            onChange={(margins) => onChange({ margins })}
          />
          <Choice
            label="Layout"
            value={preferences.flow}
            options={[
              ["paginated", "Pages"],
              ["scrolled", "Scroll"],
            ]}
            onChange={(flow) => onChange({ flow })}
          />
          <Choice
            label="Alignment"
            value={preferences.justify ? "justify" : "start"}
            options={[
              ["justify", "Justified"],
              ["start", "Left"],
            ]}
            onChange={(alignment) => onChange({ justify: alignment === "justify" })}
          />
        </>
      )}
      {reader === "pdf" && (
        <>
          <Choice
            label="Fit"
            value={preferences.fit}
            options={[
              ["screen", "Page"],
              ["width", "Width"],
            ]}
            onChange={(fit) => onChange({ fit, zoom: 1 })}
          />
          <Stepper
            label="Zoom"
            value={preferences.zoom}
            text={`${Math.round(preferences.zoom * 100)}%`}
            minimum={0.5}
            maximum={4}
            step={0.25}
            onChange={(zoom) => onChange({ zoom })}
          />
        </>
      )}
      {reader === "pages" && (
        <>
          <Choice
            label="Layout"
            value={preferences.layout}
            options={[
              ["pages", "Pages"],
              ["strip", "Vertical strip"],
            ]}
            onChange={(layout) => onChange({ layout })}
          />
          {preferences.layout === "pages" && (
            <>
              <Choice
                label="Fit"
                value={preferences.fit}
                options={[
                  ["screen", "Screen"],
                  ["width", "Width"],
                ]}
                onChange={(fit) => onChange({ fit })}
              />
              {preferences.fit === "screen" && (
                <Choice
                  label="Pages per view"
                  value={preferences.spread}
                  options={[
                    ["auto", "Auto"],
                    ["single", "One"],
                    ["double", "Two"],
                  ]}
                  onChange={(spread) => onChange({ spread })}
                />
              )}
              <Choice
                label="Reading direction"
                value={direction}
                options={[
                  ["ltr", "Left to right"],
                  ["rtl", "Right to left"],
                ]}
                onChange={onDirection}
              />
            </>
          )}
        </>
      )}
    </aside>
  );
}
