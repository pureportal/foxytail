import { themeSteps, type Theme } from "@foxytail/design";
import { useTheme } from "./ThemeProvider";
import { AccentPicker } from "./AccentPicker";
import { AdvancedAppearance } from "./AdvancedAppearance";
import { AppearancePreview } from "./AppearancePreview";
import { Segmented } from "./Segmented";
import { ThemePresets } from "./ThemePresets";
import "./appearance.css";

export function Appearance() {
  const { theme, update, error } = useTheme();
  const layout = (change: Partial<Theme["layout"]>) =>
    update({ ...theme, layout: { ...theme.layout, ...change } });
  const typography = (change: Partial<Theme["typography"]>) =>
    update({ ...theme, typography: { ...theme.typography, ...change } });
  return (
    <div className="appearance">
      <div className="appearance-layout">
        <div className="appearance-preview-column">
          <AppearancePreview theme={theme} />
        </div>
        <div className="appearance-controls">
          <section className="appearance-section">
            <h3>Theme</h3>
            <ThemePresets theme={theme} onChoose={update} />
            <AccentPicker theme={theme} onChange={update} />
          </section>
          <section className="appearance-section">
            <h3>Text</h3>
            <Segmented
              label="Size"
              value={theme.typography.scale}
              options={themeSteps.scale}
              onChange={(scale) => typography({ scale })}
            />
            <Segmented
              label="Font"
              value={theme.typography.family}
              options={[
                ["Sans", "sans"],
                ["Serif", "serif"],
              ]}
              onChange={(family) => typography({ family })}
            />
          </section>
          <section className="appearance-section">
            <h3>Layout</h3>
            <Segmented
              label="Navigation"
              value={theme.layout.navigation}
              options={[
                ["Sidebar", "sidebar"],
                ["Top bar", "top"],
              ]}
              onChange={(navigation) => layout({ navigation })}
            />
            <Segmented
              label="Spacing"
              value={theme.layout.spacing}
              options={themeSteps.spacing}
              onChange={(spacing) => layout({ spacing })}
            />
            <Segmented
              label="Posters"
              value={theme.layout.posterWidth}
              options={themeSteps.posterWidth}
              onChange={(posterWidth) => layout({ posterWidth })}
            />
            <Segmented
              label="Corners"
              value={theme.layout.radius}
              options={themeSteps.radius}
              onChange={(radius) => layout({ radius })}
            />
            <Segmented
              label="Ratings on posters"
              value={theme.layout.rating}
              options={[
                ["Off", "off"],
                ["Median", "median"],
                ["Critics", "critics"],
                ["Audience", "audience"],
              ]}
              onChange={(rating) => layout({ rating })}
            />
            <div className="appearance-toggles">
              <label className="appearance-toggle">
                <input
                  type="checkbox"
                  checked={theme.layout.backdrops}
                  onChange={(event) => layout({ backdrops: event.target.checked })}
                />
                Backdrops
              </label>
              <label className="appearance-toggle">
                <input
                  type="checkbox"
                  checked={theme.layout.motion === "reduced"}
                  onChange={(event) =>
                    layout({ motion: event.target.checked ? "reduced" : "system" })
                  }
                />
                Reduce motion
              </label>
            </div>
          </section>
          <AdvancedAppearance theme={theme} onChange={update} />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
