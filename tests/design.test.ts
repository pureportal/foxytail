import assert from "node:assert/strict";
import test from "node:test";
import {
  accentChoices,
  accentText,
  contrastIssues,
  contrastRatio,
  defaultTheme,
  parseTheme,
  posterRatings,
  serializeTheme,
  themeMetrics,
  themeRanges,
  themeStep,
  themeSteps,
  themes,
  themeStorageKey,
  type Theme,
} from "../packages/design/src/index.ts";

const surfaces = ["background", "surface", "raised"] as const;
const foregrounds = ["text", "muted", "accent", "danger", "success", "warning"] as const;
const layoutChoices = {
  navigation: ["sidebar", "top"],
  motion: ["system", "reduced"],
  rating: posterRatings,
} as const;
const layoutAmounts = {
  spacing: themeRanges.spacing,
  radius: themeRanges.radius,
  posterWidth: themeRanges.posterWidth,
} as const;

test("presets have unique names and a stable default and storage key", () => {
  assert.deepEqual(
    themes.map((theme) => theme.name),
    [
      "Ember",
      "Midnight",
      "Evergreen",
      "Graphite",
      "Rosé",
      "Ocean",
      "Daylight",
      "Paper",
      "High contrast",
    ],
  );
  assert.equal(new Set(themes.map((theme) => theme.name)).size, themes.length);
  assert.equal(defaultTheme.name, "Ember");
  assert.equal(themeStorageKey, "foxytail.appearance");
});

for (const theme of themes) {
  test(`${theme.name} survives JSON export and import without mutation or shared references`, () => {
    const original = structuredClone(theme);
    const serialized = serializeTheme(theme);
    const restored = parseTheme(serialized);
    assert.deepEqual(restored, original);
    assert.equal(serializeTheme(restored), serialized);
    assert.notEqual(restored.colors, theme.colors);
    assert.notEqual(restored.layout, theme.layout);
    assert.notEqual(restored.typography, theme.typography);
    restored.colors.text = "#123456";
    restored.layout.backdrops = !theme.layout.backdrops;
    assert.deepEqual(theme, original);
  });

  test(`${theme.name} has readable text, semantic colors, and accent button text`, () => {
    for (const background of surfaces) {
      for (const foreground of foregrounds) {
        assert.ok(
          contrastRatio(theme.colors[foreground], theme.colors[background]) >= 4.5,
          `${theme.name}: ${foreground} on ${background} must meet 4.5:1`,
        );
      }
    }
    assert.ok(contrastRatio(accentText(theme.colors.accent), theme.colors.accent) >= 4.5);
    assert.deepEqual(contrastIssues(theme.colors), []);
  });

  test(`${theme.name} offers only accent swatches that stay readable`, () => {
    const choices = accentChoices(theme.colors);
    assert.ok(choices.length >= 4);
    for (const accent of choices)
      assert.doesNotThrow(() =>
        parseTheme(JSON.stringify({ ...theme, colors: { ...theme.colors, accent } })),
      );
  });
}

test("contrast ratio matches reference endpoints and is symmetric", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#123456", "#123456"), 1);
  assert.equal(contrastRatio("#ABCDEF", "#123456"), contrastRatio("#123456", "#abcdef"));
  assert.ok(Math.abs(contrastRatio("#ff0000", "#ffffff") - 3.9985) < 0.001);
});

test("accentText chooses the more legible foreground for light, dark, and midtone accents", () => {
  assert.equal(accentText("#ffffff"), "#000000");
  assert.equal(accentText("#000000"), "#ffffff");
  for (const accent of ["#777777", "#ff0000", "#00ff00", "#0000ff", "#8080ff"]) {
    const actual = contrastRatio(accent, accentText(accent));
    assert.equal(
      actual,
      Math.max(contrastRatio(accent, "#000000"), contrastRatio(accent, "#ffffff")),
    );
    assert.ok(actual >= 4.5, `${accent} must have readable button text`);
  }
});

test("custom themes retain readable filled controls with midtone accents", () => {
  const theme = parseTheme(
    JSON.stringify({
      ...defaultTheme,
      colors: {
        ...defaultTheme.colors,
        background: "#000000",
        surface: "#000000",
        raised: "#000000",
        accent: "#777777",
      },
    }),
  );
  assert.ok(contrastRatio(theme.colors.accent, accentText(theme.colors.accent)) >= 4.5);
});

test("import trims the name and normalizes hex case", () => {
  const input = structuredClone(defaultTheme);
  input.name = "  Cinema  ";
  for (const key of Object.keys(input.colors) as (keyof Theme["colors"])[]) {
    input.colors[key] = input.colors[key].toUpperCase();
  }
  assert.deepEqual(parseTheme(JSON.stringify(input)), { ...defaultTheme, name: "Cinema" });
});

test("all supported layout options round-trip", () => {
  for (const [key, choices] of Object.entries(layoutChoices)) {
    for (const choice of choices) {
      const theme = { ...defaultTheme, layout: { ...defaultTheme.layout, [key]: choice } };
      assert.deepEqual(parseTheme(JSON.stringify(theme)), theme);
    }
  }
  for (const [key, range] of Object.entries(layoutAmounts)) {
    for (const value of [range.min, range.max]) {
      const theme = { ...defaultTheme, layout: { ...defaultTheme.layout, [key]: value } };
      assert.deepEqual(parseTheme(JSON.stringify(theme)), theme);
    }
  }
  const theme: Theme = {
    ...defaultTheme,
    name: "Personal cinema",
    typography: { scale: 130, family: "serif" },
    layout: {
      navigation: "top",
      spacing: 75,
      radius: 0,
      posterWidth: 240,
      backdrops: false,
      rating: "critics",
      motion: "reduced",
    },
  };
  assert.deepEqual(parseTheme(serializeTheme(theme)), theme);
});

test("rejects malformed JSON and oversized input", () => {
  for (const source of ["", "{", '{"version":1,}', "undefined", "null null"]) {
    assert.throws(() => parseTheme(source), /JSON/i);
  }
  assert.throws(() => parseTheme(" ".repeat(16385)), /large|16 KB/i);
});

test("rejects non-object roots and missing schema fields", () => {
  for (const value of [null, [], "theme", 1, true]) {
    assert.throws(() => parseTheme(JSON.stringify(value)), /theme/i);
  }
  for (const key of Object.keys(defaultTheme)) {
    const value: Record<string, unknown> = structuredClone(defaultTheme);
    delete value[key];
    assert.throws(() => parseTheme(JSON.stringify(value)), /theme|option|color/i, key);
  }
});

test("rejects unsupported versions and invalid names and containers", () => {
  for (const version of [0, 1, 3, "2", null, [2]]) {
    assert.throws(() => parseTheme(JSON.stringify({ ...defaultTheme, version })), /theme/i);
  }
  for (const name of ["", "   ", "x".repeat(61), "Cinema\n", "Cinema\u0000", 7, ["Cinema"]]) {
    assert.throws(() => parseTheme(JSON.stringify({ ...defaultTheme, name })), /theme/i);
  }
  for (const key of ["colors", "layout", "typography"]) {
    for (const value of [null, [], "value", true]) {
      assert.throws(() => parseTheme(JSON.stringify({ ...defaultTheme, [key]: value })), /theme/i);
    }
  }
});

test("rejects unsupported modes and modes with the wrong type", () => {
  for (const mode of ["system", "DARK", null, 1, {}, ["dark"], ["light"]]) {
    assert.throws(
      () => parseTheme(JSON.stringify({ ...defaultTheme, mode })),
      /theme/i,
      JSON.stringify(mode),
    );
  }
});

for (const [key, choices] of Object.entries(layoutChoices)) {
  test(`rejects invalid and coerced ${key} values`, () => {
    for (const value of ["unsupported", null, 1, true, {}, [choices[0]]]) {
      assert.throws(
        () =>
          parseTheme(
            JSON.stringify({
              ...defaultTheme,
              layout: { ...defaultTheme.layout, [key]: value },
            }),
          ),
        /option|theme/i,
        JSON.stringify(value),
      );
    }
    const layout: Record<string, unknown> = { ...defaultTheme.layout };
    delete layout[key];
    assert.throws(() => parseTheme(JSON.stringify({ ...defaultTheme, layout })), /option/i);
  });
}

test("backdrops requires a boolean", () => {
  for (const backdrops of [null, 0, 1, "false", "true", [], [false]]) {
    assert.throws(
      () =>
        parseTheme(
          JSON.stringify({
            ...defaultTheme,
            layout: { ...defaultTheme.layout, backdrops },
          }),
        ),
      /backdrops/i,
    );
  }
});

test("every palette entry requires a six-digit hex color", () => {
  for (const key of Object.keys(defaultTheme.colors)) {
    for (const value of [
      null,
      123456,
      "#fff",
      "#12345678",
      "#gggggg",
      "red",
      " #ffffff",
      ["#ffffff"],
    ]) {
      assert.throws(
        () =>
          parseTheme(
            JSON.stringify({ ...defaultTheme, colors: { ...defaultTheme.colors, [key]: value } }),
          ),
        /color/i,
        `${key}: ${JSON.stringify(value)}`,
      );
    }
    const colors: Record<string, unknown> = { ...defaultTheme.colors };
    delete colors[key];
    assert.throws(() => parseTheme(JSON.stringify({ ...defaultTheme, colors })), /color/i);
  }
});

test("rejects unreadable foregrounds on every surface", () => {
  for (const background of surfaces) {
    for (const foreground of foregrounds) {
      const colors = { ...defaultTheme.colors, [foreground]: defaultTheme.colors[background] };
      assert.throws(() => parseTheme(JSON.stringify({ ...defaultTheme, colors })), /contrast/i);
    }
  }
});

test("rejects executable CSS and URL payloads in color tokens", () => {
  for (const accent of [
    "url(https://example.invalid/track)",
    "var(--unsafe)",
    "#ffffff; background:url(https://example.invalid/track)",
    "expression(alert(1))",
    "</style><script>alert(1)</script>",
  ]) {
    assert.throws(
      () =>
        parseTheme(
          JSON.stringify({
            ...defaultTheme,
            colors: { ...defaultTheme.colors, accent },
          }),
        ),
      /color/i,
    );
  }
});

test("discarded keys cannot inject CSS or pollute prototypes", () => {
  const value = JSON.parse(serializeTheme(defaultTheme));
  const malicious = JSON.parse(
    '{"__proto__":{"designPolluted":true},"constructor":{"prototype":{"designPolluted":true}},"css":"body{display:none}","script":"alert(1)"}',
  );
  Object.assign(value, { css: malicious.css, script: malicious.script });
  for (const target of [value, value.colors, value.layout]) {
    for (const key of ["__proto__", "constructor"]) {
      Object.defineProperty(target, key, { value: malicious[key], enumerable: true });
    }
  }
  const parsed = parseTheme(JSON.stringify(value));
  assert.deepEqual(parsed, defaultTheme);
  assert.equal(Object.getPrototypeOf(parsed), Object.prototype);
  assert.equal(Object.hasOwn(Object.prototype, "designPolluted"), false);
  assert.equal(serializeTheme(parsed), serializeTheme(defaultTheme));
});

test("serialization validates runtime input instead of exporting an unusable theme", () => {
  const invalid = {
    ...defaultTheme,
    colors: { ...defaultTheme.colors, text: defaultTheme.colors.surface },
  };
  assert.throws(() => serializeTheme(invalid), /contrast/i);
});

for (const [key, range] of Object.entries(layoutAmounts)) {
  test(`rejects ${key} values outside the range or off the step`, () => {
    const outside: unknown[] = [range.min - range.step, range.max + range.step, "100", null, 1.5];
    const values = range.step > 1 ? [...outside, range.min + 1] : outside;
    for (const value of values) {
      assert.throws(
        () =>
          parseTheme(
            JSON.stringify({ ...defaultTheme, layout: { ...defaultTheme.layout, [key]: value } }),
          ),
        /invalid/i,
        `${key}: ${JSON.stringify(value)}`,
      );
    }
  });
}

test("typography accepts the supported range and fonts only", () => {
  for (const scale of [themeRanges.scale.min, 100, themeRanges.scale.max]) {
    const theme = { ...defaultTheme, typography: { ...defaultTheme.typography, scale } };
    assert.deepEqual(parseTheme(JSON.stringify(theme)), theme);
  }
  for (const scale of [75, 145, 102, "100", null]) {
    assert.throws(
      () =>
        parseTheme(
          JSON.stringify({ ...defaultTheme, typography: { ...defaultTheme.typography, scale } }),
        ),
      /text size/i,
    );
  }
  for (const family of ["mono", "Serif", null, 1]) {
    assert.throws(
      () =>
        parseTheme(
          JSON.stringify({ ...defaultTheme, typography: { ...defaultTheme.typography, family } }),
        ),
      /font/i,
    );
  }
});

test("named steps sit inside their ranges and are recognized", () => {
  for (const [key, steps] of Object.entries(themeSteps)) {
    const range = themeRanges[key as keyof typeof themeRanges];
    for (const [name, value] of steps) {
      assert.ok(value >= range.min && value <= range.max && (value - range.min) % range.step === 0);
      assert.equal(themeStep(key as keyof typeof themeSteps, value), name);
    }
  }
  assert.equal(themeStep("radius", 13), null);
});

test("metrics preserve touch targets and follow spacing, corners, posters and text size", () => {
  const original = structuredClone(defaultTheme);
  const comfortable = themeMetrics(defaultTheme);
  const compact = themeMetrics({
    ...defaultTheme,
    layout: { ...defaultTheme.layout, spacing: 80 },
  });
  assert.ok(compact.gap < comfortable.gap);
  assert.ok(compact.padding < comfortable.padding);
  assert.equal(compact.controlHeight, 44);
  assert.equal(compact.radius, comfortable.radius);
  assert.equal(compact.posterWidth, comfortable.posterWidth);
  const square = themeMetrics({ ...defaultTheme, layout: { ...defaultTheme.layout, radius: 4 } });
  assert.ok(square.radius < comfortable.radius);
  assert.ok(square.panelRadius < comfortable.panelRadius);
  assert.equal(square.gap, comfortable.gap);
  assert.equal(
    themeMetrics({ ...defaultTheme, layout: { ...defaultTheme.layout, posterWidth: 208 } })
      .posterWidth,
    208,
  );
  assert.equal(
    themeMetrics({ ...defaultTheme, typography: { ...defaultTheme.typography, scale: 115 } })
      .fontScale,
    1.15,
  );
  assert.ok(
    themeMetrics({ ...defaultTheme, layout: { ...defaultTheme.layout, radius: 28 } }).panelRadius <=
      32,
  );
  for (const theme of themes) {
    for (const value of Object.values(themeMetrics(theme)))
      assert.ok(Number.isFinite(value) && value > 0);
    assert.deepEqual(
      themeMetrics({
        ...theme,
        layout: { ...theme.layout, navigation: "top", backdrops: false, motion: "reduced" },
      }),
      themeMetrics(theme),
    );
  }
  assert.deepEqual(defaultTheme, original);
});
