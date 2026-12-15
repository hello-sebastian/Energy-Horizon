import type { CardConfig, CardConfigInput } from "../types";
import { resolveComparisonPreset } from "../types";
import {
  parseInterpretationMode,
  parseNeutralThresholdT
} from "../interpretation-semantics";

/**
 * Full-Coverage Visual Editor (v1.2.0) — load/save normalization (research R8,
 * FR-908-I, FR-908-V).
 *
 * - **Load** (`normalizeForLoad`): pre-fills `comparison_preset` from the
 *   deprecated `comparison_mode` when empty, and resolves `show_forecast` as
 *   `config.show_forecast ?? config.forecast ?? true` for display. The legacy
 *   keys are kept in the object so the preservative merge copies them through;
 *   only **save** normalizes them away.
 * - **Save** (`normalizeForSave`): emits `comparison_preset` (replacing, not
 *   duplicating, `comparison_mode`) and `show_forecast` (dropping the
 *   `forecast` alias).
 *
 * Both are pure: they return new objects and never mutate their input.
 */

/**
 * Parses the raw `forecast_gap_handling` YAML value (issue #87, FR-901-C/D).
 *
 * Valid: `"zero"` (default — gap-filled buckets count toward the forecast) or
 * `"ignore"` (pre-#87 math over real points only). Anything else resolves to
 * the default `"zero"`; an invalid non-empty value warns under `debug` (same
 * enum-ish pattern as `parseInterpretationMode`).
 */
export function parseForecastGapHandling(
  raw: unknown,
  opts?: { debug?: boolean; log?: (message: string) => void }
): "zero" | "ignore" {
  if (raw === "zero" || raw === "ignore") {
    return raw;
  }
  if (opts?.debug && raw != null && String(raw).trim() !== "") {
    opts.log?.(
      `[Energy Horizon] Unrecognized forecast_gap_handling ${JSON.stringify(
        raw
      )} — using zero.`
    );
  }
  return "zero";
}

/**
 * Normalizes a raw incoming config for display in the editor.
 *
 * - `comparison_preset` is pre-filled from `comparison_mode` when empty.
 * - `show_forecast` resolves as `config.show_forecast ?? config.forecast ?? true`.
 * - `interpretation` / `neutral_threshold` are parsed to their canonical
 *   values (same behavior as the card `setConfig`). `neutral_threshold`
 *   resolves from the canonical key, falling back to the deprecated
 *   `neutral_interpretation` alias.
 * - `forecast_gap_handling` resolves to `"zero"` / `"ignore"` (issue #87,
 *   FR-901-C/D); invalid → warn (debug) → `"zero"`.
 *
 * The deprecated `comparison_mode`, legacy `forecast`, and deprecated
 * `neutral_interpretation` keys are preserved in the returned object (the
 * preservative merge copies them through); they are only removed on save by
 * {@link normalizeForSave}.
 */
export function normalizeForLoad(config: CardConfigInput): CardConfig {
  // The deprecated `comparison_mode` and legacy `forecast` keys are KEPT in the
  // loaded object (the preservative merge copies them through); only save
  // normalizes them away (research R8).
  const comparison_preset = resolveComparisonPreset(config);

  // `show_forecast ?? forecast ?? true`: an explicit `false` is preserved
  // (only `undefined` falls through to the alias / default).
  const show_forecast =
    config.show_forecast ?? config.forecast ?? true;

  const interpretation = parseInterpretationMode(config.interpretation, {
    debug: Boolean(config.debug),
    log: (message) => {
      console.warn(message);
    }
  });
  const neutral_threshold = parseNeutralThresholdT(config);
  const forecast_gap_handling = parseForecastGapHandling(
    config.forecast_gap_handling,
    {
      debug: Boolean(config.debug),
      log: (message) => {
        console.warn(message);
      }
    }
  );

  return {
    ...config,
    comparison_preset,
    show_forecast,
    interpretation,
    neutral_threshold,
    forecast_gap_handling
  } as CardConfig;
}

/**
 * Normalizes a config for emission (`config-changed` detail / saved YAML).
 *
 * - Emits `comparison_preset` and **removes** the deprecated `comparison_mode`
 *   (replaces, not duplicates — FR-908-I).
 * - Emits `show_forecast` and **removes** the legacy `forecast` alias
 *   (FR-908-V).
 * - Emits `neutral_threshold` and **removes** the deprecated
 *   `neutral_interpretation` alias (replaces, not duplicates).
 *
 * Every other key (including unknown / future keys) is copied through
 * unchanged. Pure: returns a new object.
 */
export function normalizeForSave(config: CardConfig): CardConfig {
  const {
    comparison_mode: _legacyComparisonMode,
    forecast: _legacyForecast,
    neutral_interpretation: _legacyNeutralInterpretation,
    ...rest
  } = config as CardConfig & {
    comparison_mode?: unknown;
    forecast?: unknown;
    neutral_interpretation?: unknown;
  };
  void _legacyComparisonMode;
  void _legacyForecast;
  void _legacyNeutralInterpretation;

  const comparison_preset = resolveComparisonPreset({
    comparison_preset: config.comparison_preset,
    comparison_mode: (config as CardConfigInput).comparison_mode
  });

  const show_forecast =
    config.show_forecast ??
    (config as CardConfigInput).forecast ??
    true;

  const neutral_threshold = parseNeutralThresholdT(config);

  return {
    ...rest,
    comparison_preset,
    show_forecast,
    neutral_threshold
  } as CardConfig;
}
