/**
 * Issue #80 verification benchmark (bug: update-skip-reserialization).
 *
 * Automated equivalent of the assessment's Reproduction steps 1–3: the steady
 * state of a live HA install is `updated()` → `EChartsRenderer.update()` firing
 * 1–10×/s with UNCHANGED inputs near the 5 000-point cap. This measures the
 * per-call cost of exactly that scenario.
 *
 * `chartTheme` is pre-set on the config, mirroring production (where
 * `buildRendererConfig` resolves it), so the renderer's `resolveChartTheme`
 * early-returns in both builds and the measurement isolates the fix's actual
 * benefit: alignment + carry-forward slot rebuild + full-dataset stringify.
 *
 * Not part of `npm test` (filename does not match the default include glob;
 * see vitest.bench.config.ts). Run:
 *
 *   TZ=UTC BENCH_LABEL=<label> npx vitest run \
 *     --config .specify/bugs/update-skip-reserialization/vitest.bench.config.ts
 */
import "../../../tests/helpers/setup-dom";
import { describe, it, expect, vi, beforeAll } from "vitest";

// Same ECharts mock pattern as tests/unit/echarts-renderer.test.ts — the
// paint path is irrelevant to the measurement; only the per-call preparation
// work (alignment, carry-forward, stringify) is being timed.
const setOptionMock = vi.fn();

vi.mock("echarts/core", () => ({
  init: vi.fn(() => ({
    setOption: setOptionMock,
    resize: vi.fn(),
    dispose: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    getModel: vi.fn(() => ({
      getComponent: vi.fn(() => undefined)
    })),
    getViewOfComponentModel: vi.fn(() => ({
      group: { getBoundingRect: vi.fn(() => ({ height: 0 })) }
    }))
  })),
  use: vi.fn()
}));

const CAP = 5000; // MAX_POINTS_PER_SERIES — src/card/axis/point-cap.ts
const DAY_MS = 86400000;
const ITERATIONS = 300;

describe("issue #80 benchmark: steady-state update() at the point cap", () => {
  let EChartsRenderer: typeof import("../../../src/card/echarts-renderer").EChartsRenderer;

  beforeAll(async () => {
    const mod = await import("../../../src/card/echarts-renderer");
    EChartsRenderer = mod.EChartsRenderer;
    globalThis.getComputedStyle = (globalThis.window as any)?.getComputedStyle;
    if (typeof (globalThis as any).ResizeObserver === "undefined") {
      (globalThis as any).ResizeObserver = vi.fn(() => ({
        observe: vi.fn(),
        disconnect: vi.fn()
      }));
    }
  });

  it("measures per-call cost of unchanged-input updates", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const renderer = new EChartsRenderer(container);

    const day0 = Date.UTC(2000, 0, 1);
    const timeline = Array.from({ length: CAP }, (_, i) => day0 + i * DAY_MS);
    const series = {
      current: {
        points: timeline.map((t, i) => ({ timestamp: t + 1000, value: i })),
        unit: "kWh",
        periodLabel: "",
        total: 0
      },
      reference: undefined,
      aggregation: "day",
      time_zone: "UTC"
    };
    const dummyTheme = {
      seriesCurrent: "#00adef",
      seriesReference: "#7f7f7f",
      referenceDotBorder: "#ffffff",
      grid: "#7f7f7f",
      primaryText: "#000000",
      secondaryText: "#000000",
      tooltipBackground: "#ffffff",
      tooltipBorder: "#7f7f7f",
      todayFullHeightLine: "#7f7f7f",
      trendHigher: "#f44336",
      trendLower: "#4caf50",
      trendSimilar: "#7f7f7f",
      trendUnknown: "#7f7f7f",
      trendMuted: "#7f7f7f",
      previewCurrent: "#000000",
      previewReference: "#7f7f7f"
    };
    const config = {
      primaryColor: "#00ADEF",
      fillCurrent: true,
      fillReference: false,
      fillCurrentOpacity: 40,
      fillReferenceOpacity: 40,
      fillCurrentGradient: false,
      fillReferenceGradient: false,
      connectNulls: true,
      comparisonMode: "year_over_year",
      language: "en-US",
      numberLocale: "en-US",
      xAxisLabelLocale: "en-US",
      precision: 1,
      forecastLabel: "Forecast",
      showForecast: false,
      showLegend: false,
      unit: "kWh",
      periodLabel: "",
      haTimeZone: "UTC",
      primaryAggregation: "day",
      mergedDurationMs: DAY_MS * CAP,
      chartTheme: dummyTheme,
      // Production shape: buildRendererConfig embeds the full timeline and the
      // resolved theme in the config, and the ready path sets the window
      // bounds + align starts so carry-forward runs per call.
      fullTimeline: timeline,
      currentWindowStartMs: day0,
      currentWindowEndMs: day0 + CAP * DAY_MS,
      windowAlignStartsMs: [day0]
    };
    const labels = { current: "Current", reference: "Reference" };

    // First call renders; excluded from the steady-state measurement.
    const tFirst = performance.now();
    renderer.update(series, timeline, config, labels);
    const firstCallMs = performance.now() - tFirst;
    expect(setOptionMock).toHaveBeenCalledTimes(1);
    setOptionMock.mockClear();

    // Steady state: identical inputs, the live-HA "nothing changed" tick.
    const t0 = performance.now();
    for (let i = 0; i < ITERATIONS; i++) {
      renderer.update(series, timeline, config, labels);
    }
    const steadyMs = performance.now() - t0;

    // Sanity: neither the old hash path nor the fast path may re-render here —
    // the two builds differ in the WORK each pays per skipped call, not in
    // whether setOption fires.
    expect(setOptionMock).toHaveBeenCalledTimes(0);

    console.log(
      "BENCH " +
        JSON.stringify({
          label: process.env.BENCH_LABEL ?? "unlabeled",
          points: CAP,
          iterations: ITERATIONS,
          firstCallMs: +firstCallMs.toFixed(1),
          steadyTotalMs: +steadyMs.toFixed(1),
          steadyPerCallMs: +(steadyMs / ITERATIONS).toFixed(4)
        })
    );

    renderer.destroy();
    document.body.removeChild(container);
  }, 120000);
});
