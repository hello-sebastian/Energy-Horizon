# Translation context: `text_summary.period.*`

Keys `text_summary.period.day`, `.week`, `.month`, `.year`, and `.reference` are **short phrases** (often prepositional) inserted into the full-sentence templates `text_summary.{consumption|production|generic}.{higher|lower|similar|neutral_band}` via the `{{referencePeriod}}` placeholder.

In each host language, the **period fragment must read correctly immediately after the comparative** in that sentence — for example, after English “higher than …”, Polish “wyższe niż …”, or German “höher als …”. Translators should adjust word order, case, and prepositions so the **composed** sentence is natural; do not assume English clause order when localizing other languages.

See `specs/903-card-ui-composition/contracts/narrative-i18n.md` and **FR-903-NI** / **FR-905-M** in the domain specs.

## Placeholder variables (`{{...}}`)

Dictionary strings may contain `{{placeholder}}` variables, filled in by the card at render time via `localize(key, variables)`. **Keep every `{{...}}` token verbatim** — translate only the surrounding text. Each locale JSON also carries a `_comments` key (metadata, never rendered) repeating these notes in-file.

| Variable | Used in | What the code injects |
| --- | --- | --- |
| `{{period}}` | `preview.indication` | Localized name of the previewed period after step-back (e.g. "May 2026"). |
| `{{maxTimeWindows}}` | `status.config_too_many_windows` | Maximum allowed number of time windows (see `MAX_WINDOWS_DEFAULT` in `src/card/time-windows/validate.ts`). |
| `{{maxSeriesPoints}}` | `status.point_cap_exceeded` | Maximum number of timeline slots per chart series (see `MAX_POINTS_PER_SERIES` in `src/card/axis/point-cap.ts`). |
| `{{confidence}}` | `forecast.confidence` | Localized confidence-level word (low / medium / high, from the `forecast.confidence.*` keys). |
| `{{deltaUnit}}` | the 9 `text_summary.*` higher/lower/neutral_band keys | Consumption difference with unit (e.g. "5.2 kWh"; "— kWh" when data is missing). |
| `{{deltaPercent}}` | the 9 `text_summary.*` higher/lower/neutral_band keys | Absolute percentage difference with `%` sign (e.g. "12%"; "—" when missing). |
| `{{referencePeriod}}` | the 12 `text_summary.*` keys (all except `.period.*`) | Localized reference-period phrase composed from `text_summary.period.*` (see above). |
| `{{key}}` | `error.missing_translation` | Identifier of a missing translation key. |

The narrative-key contract (including the `{{referencePeriod}}` mandate) lives in `specs/903-card-ui-composition/contracts/narrative-i18n.md`.
