import { describe, expect, it, vi } from "vitest";
import type { HomeAssistant } from "../../src/ha-types";
import type {
  CardConfig,
  CardState,
  MergedTimeWindowConfig,
  ReadyState
} from "../../src/card/types";
import type { InterpretationSemanticsResult } from "../../src/card/interpretation-semantics";
import { buildMergedTimeWindowConfig } from "../../src/card/time-windows";
import { buildPickerDemoState } from "../../src/card/picker/attach-picker";
import {
  buildRendererConfig,
  clampOpacity,
  isForecastLineVisible,
  resolveChartTheme,
  type RendererConfigHost
} from "../../src/card/renderer-config";

const NOW = new Date("2025-06-15T12:00:00Z");
const YEAR_MS = 31_536_000_000;

const DEFAULT_MERGED: MergedTimeWindowConfig = buildMergedTimeWindowConfig({
  comparison_preset: "year_over_year"
});

function makeHass(): HomeAssistant {
  return {
    language: "en",
    locale: { language: "en", number_format: "language" },
    config: { time_zone: "UTC" }
  } as unknown as HomeAssistant;
}

function makeConfig(overrides: Partial<CardConfig> = {}): CardConfig {
  return {
    type: "custom:energy-horizon-card",
    entity: "sensor.energy",
    comparison_preset: "year_over_year",
    interpretation: "consumption",
    neutral_threshold: 2,
    ...overrides
  } as CardConfig;
}

/**
 * Minimal `:host` double: plain node has no `getComputedStyle`, so every CSS
 * token takes its documented fallback; `style` only needs the three methods
 * `resolveSeriesCurrentColor` touches.
 */
function makeFakeNode(): HTMLElement {
  return {
    style: {
      getPropertyValue: () => "",
      setProperty: () => undefined,
      removeProperty: () => ""
    }
  } as unknown as HTMLElement;
}

function makeHost(
  state: CardState,
  overrides: Partial<RendererConfigHost> = {}
): RendererConfigHost {
  return {
    hass: makeHass(),
    cardConfig: makeConfig(),
    state,
    hostNode: makeFakeNode(),
    localizeOrError: vi.fn((key: string) => key),
    interpretationSemantics: vi.fn(
      (): InterpretationSemanticsResult => ({ outcome: "insufficient_data" })
    ),
    mergedDurationMs: vi.fn(() => YEAR_MS),
    ...overrides
  };
}

/** A ready state from the deterministic demo pipeline (unit "kWh"). */
function demoState(
  config = makeConfig(),
  merged = DEFAULT_MERGED
): ReadyState {
  return buildPickerDemoState(makeHass(), config, merged, NOW) as ReadyState;
}

describe("clampOpacity", () => {
  it("keeps in-range numeric values", () => {
    expect(clampOpacity(0)).toBe(0);
    expect(clampOpacity(30)).toBe(30);
    expect(clampOpacity(100)).toBe(100);
  });

  it("coerces numeric strings", () => {
    expect(clampOpacity("75")).toBe(75);
  });

  it("falls back to 30 for absent, non-numeric, or out-of-range values", () => {
    expect(clampOpacity(150)).toBe(40);
    expect(clampOpacity(-1)).toBe(40);
    expect(clampOpacity("abc")).toBe(40);
    expect(clampOpacity(undefined)).toBe(40);
    expect(clampOpacity(Number.NaN)).toBe(40);
    // Preserved original quirk: Number(null) === 0, an in-range value.
    expect(clampOpacity(null)).toBe(0);
  });
});

describe("isForecastLineVisible", () => {
  it("is on by default", () => {
    expect(isForecastLineVisible(makeConfig())).toBe(true);
    expect(isForecastLineVisible(makeConfig({ show_forecast: true }))).toBe(
      true
    );
  });

  it("is off only for an explicit show_forecast: false", () => {
    expect(isForecastLineVisible(makeConfig({ show_forecast: false }))).toBe(
      false
    );
  });
});

describe("resolveChartTheme", () => {
  it("resolves the documented fallbacks when getComputedStyle is absent (plain node)", () => {
    const theme = resolveChartTheme(makeFakeNode(), "#ff0000");
    expect(theme.seriesCurrent).toBe("#119894");
    expect(theme.seriesReference).toBe("rgba(127, 127, 127, 0.4)");
    expect(theme.grid).toBe("rgba(127, 127, 127, 0.3)");
    expect(theme.primaryText).toBe("rgba(0, 0, 0, 0.87)");
    expect(theme.secondaryText).toBe("rgba(0, 0, 0, 0.87)");
    expect(theme.tooltipBackground).toBe("#ffffff");
    expect(theme.referenceDotBorder).toBe("#ffffff");
    expect(theme.trendHigher).toBe("#f44336");
    expect(theme.trendLower).toBe("#4caf50");
    // FR-018 tone scale: the shifted current takes the primary-text fallback,
    // the shifted reference stays at the disabled-text fallback (its opacity
    // de-emphasis lives in the renderer's lineStyle, not here).
    expect(theme.previewCurrent).toBe("rgba(0, 0, 0, 0.87)");
    expect(theme.previewReference).toBe("rgba(127, 127, 127, 0.55)");
  });

  it("maps the preview series to the theme's text tokens (FR-018: dominant primary tone + disabled tone)", () => {
    const tokenMap: Record<string, string> = {
      "--primary-text-color": "#aabbcc",
      "--disabled-text-color": "#556677"
    };
    const fakeGetComputedStyle: typeof globalThis.getComputedStyle = (
      host
    ) =>
      ({
        getPropertyValue: (prop: string) => tokenMap[prop] ?? ""
      }) as unknown as CSSStyleDeclaration;

    const prevGetComputedStyle = globalThis.getComputedStyle;
    (globalThis as Record<string, unknown>).getComputedStyle =
      fakeGetComputedStyle;
    try {
      const theme = resolveChartTheme(makeFakeNode(), "#ff0000");
      // The leading preview line (shifted current) takes the theme's strongest
      // text tone so it dominates the preview.
      expect(theme.previewCurrent).toBe("#aabbcc");
      // The reference preview line keeps the disabled-text tone; the
      // de-emphasis is a fixed lineStyle.opacity in the renderer.
      expect(theme.previewReference).toBe("#556677");
    } finally {
      restoreGetComputedStyle(prevGetComputedStyle);
    }
  });

  it("sanitizes an unparseable --secondary-text-color (broken theme) to the reference fallback", () => {
    const tokenMap: Record<string, string> = {
      "--secondary-text-color": "primary"
    };
    const fakeGetComputedStyle: typeof globalThis.getComputedStyle = (
      host
    ) =>
      ({
        getPropertyValue: (prop: string) => tokenMap[prop] ?? ""
      }) as unknown as CSSStyleDeclaration;

    const prevGetComputedStyle = globalThis.getComputedStyle;
    (globalThis as Record<string, unknown>).getComputedStyle =
      fakeGetComputedStyle;
    try {
      const theme = resolveChartTheme(makeFakeNode(), "#ff0000");
      // The value feeds addColorStop via the fill gradient — it must never
      // reach the canvas unparseable.
      expect(theme.seriesReference).toBe("rgba(127, 127, 127, 0.4)");
    } finally {
      restoreGetComputedStyle(prevGetComputedStyle);
    }
  });
});

function restoreGetComputedStyle(
  prev: typeof globalThis.getComputedStyle | undefined
) {
  if (prev === undefined) {
    delete (globalThis as Record<string, unknown>).getComputedStyle;
  } else {
    (globalThis as Record<string, unknown>).getComputedStyle = prev;
  }
}

describe("buildRendererConfig — zeroIncrementAsGap mapping (refine zero-increment-as-gap)", () => {
  it("defaults to true in the placeholder (non-ready) config", () => {
    // Default-ON (owner gate decision, 2026-12-16): the switch styles
    // zero-increment buckets out of the box; opt out with `false`.
    const host = makeHost({ status: "loading" });
    const rc = buildRendererConfig(host, [1, 2, 3]);
    expect(rc.zeroIncrementAsGap).toBe(true);
  });

  it("defaults to true on the ready path when the YAML key is omitted", () => {
    const rc = buildRendererConfig(makeHost(demoState()));
    expect(rc.zeroIncrementAsGap).toBe(true);
  });

  it("maps an explicit false (opt-out renders zeros solid)", () => {
    const config = makeConfig({ zero_increment_as_gap: false });
    const host = makeHost(demoState(config), { cardConfig: config });
    expect(buildRendererConfig(host).zeroIncrementAsGap).toBe(false);
  });

  it("maps an explicit true", () => {
    const config = makeConfig({ zero_increment_as_gap: true });
    const host = makeHost(demoState(config), { cardConfig: config });
    expect(buildRendererConfig(host).zeroIncrementAsGap).toBe(true);
  });
});

describe("buildRendererConfig", () => {
  it("returns a placeholder config for a non-ready state", () => {
    const host = makeHost({ status: "loading" });
    const rc = buildRendererConfig(host, [1, 2, 3]);
    expect(rc.unit).toBe("");
    expect(rc.periodLabel).toBe("");
    expect(rc.chartTrend).toBe("unknown");
    expect(rc.chartSemanticOutcome).toBe("insufficient_data");
    expect(rc.forecastTotal).toBeUndefined();
    expect(rc.showReferenceComparison).toBe(false);
    expect(rc.singleWindowMode).toBe(true);
    expect(rc.showForecast).toBe(true);
    expect(rc.primaryAggregation).toBe("day");
    expect(rc.comparisonMode).toBe("year_over_year");
    expect(rc.language).toBe("en");
    expect(rc.haTimeZone).toBe("UTC");
    expect(rc.fullTimeline).toEqual([1, 2, 3]);
    expect(rc.mergedDurationMs).toBe(YEAR_MS);
    expect(host.localizeOrError).toHaveBeenCalledWith("forecast.current_forecast");
    expect(rc.forecastLabel).toBe("forecast.current_forecast");
  });

  it("builds the ready config from a ready state", () => {
    const state = demoState();
    const host = makeHost(state);
    const rc = buildRendererConfig(host);
    expect(rc.unit).toBe("kWh");
    expect(rc.periodLabel).not.toBe("");
    expect(rc.singleWindowMode).toBe(false);
    expect(rc.showForecast).toBe(true);
    expect(rc.showReferenceComparison).toBe(true);
    expect(rc.forecastTotal).toBeTypeOf("number");
    expect(rc.language).toBe("en");
    expect(rc.numberLocale).toBe("en");
    expect(rc.haTimeZone).toBe("UTC");
    expect(rc.chartTrend).toBe(state.textSummary.trend);
    expect(rc.chartSemanticOutcome).toBe("insufficient_data");
    expect(host.interpretationSemantics).toHaveBeenCalledTimes(1);
    expect(rc.currentWindowStartMs).toBe(Date.UTC(2025, 0, 1));
    expect(rc.windowAlignStartsMs?.length).toBe(2);
    // Issue #87 (solution d): the panel→renderer sync field is retired — panel,
    // dot and segment agree structurally via the shared comparison moment, so
    // there is no DTO channel left to drift.
    expect("panelReferenceCumulative" in rc).toBe(false);
    expect(rc.mergedDurationMs).toBe(YEAR_MS);
  });

  it("hides the forecast line for show_forecast: false", () => {
    const config = makeConfig({ show_forecast: false });
    const host = makeHost(demoState(config), { cardConfig: config });
    expect(buildRendererConfig(host).showForecast).toBe(false);
  });

  it("clamps out-of-range fill opacities", () => {
    const config = makeConfig({
      fill_current_opacity: 250,
      fill_reference_opacity: 40
    });
    const host = makeHost(demoState(config), { cardConfig: config });
    const rc = buildRendererConfig(host);
    expect(rc.fillCurrentOpacity).toBe(40);
    expect(rc.fillReferenceOpacity).toBe(40);
  });

  it("defaults gradient fills to true and honors explicit values", () => {
    const host = makeHost(demoState());
    const rc = buildRendererConfig(host);
    expect(rc.fillCurrentGradient).toBe(true);
    expect(rc.fillReferenceGradient).toBe(true);

    const config = makeConfig({
      fill_current_gradient: false,
      fill_reference_gradient: false
    });
    const host2 = makeHost(demoState(config), { cardConfig: config });
    const rc2 = buildRendererConfig(host2);
    expect(rc2.fillCurrentGradient).toBe(false);
    expect(rc2.fillReferenceGradient).toBe(false);
  });

  it("honors a forced x-axis format over the adaptive mode", () => {
    const config = makeConfig({ x_axis_format: "HH:mm" });
    const host = makeHost(demoState(config), { cardConfig: config });
    const rc = buildRendererConfig(host);
    expect(rc.xAxisMode).toBe("forced");
    expect(rc.xAxisFormatPattern).toBe("HH:mm");
  });

  it("uses the adaptive x-axis mode when no format is forced", () => {
    const rc = buildRendererConfig(makeHost(demoState()));
    expect(rc.xAxisMode).toBe("adaptive");
    expect(rc.xAxisFormatPattern).toBeUndefined();
  });

  it("builds a single-window config from a single-window merged config", () => {
    const config = makeConfig();
    const merged: MergedTimeWindowConfig = { ...DEFAULT_MERGED, count: 1 };
    const host = makeHost(demoState(config, merged), { cardConfig: config });
    const rc = buildRendererConfig(host);
    expect(rc.singleWindowMode).toBe(true);
    expect(rc.showForecast).toBe(false);
    expect(rc.showReferenceComparison).toBe(false);
    // forecastTotal is not single-window-gated in the original (verbatim move):
    // the ready state's forecast stats ride through unchanged.
    expect(rc.forecastTotal).toBeTypeOf("number");
    expect(rc.chartSemanticOutcome).toBe("neutral");
    // The original called the semantics unconditionally (result unused in
    // single-window mode) — the verbatim move keeps the call.
    expect(host.interpretationSemantics).toHaveBeenCalledTimes(1);
  });
});
