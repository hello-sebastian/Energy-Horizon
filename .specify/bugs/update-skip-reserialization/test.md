# Bug Verification: Chart update no longer re-serializes the dataset on unchanged hass ticks

- **Slug**: update-skip-reserialization
- **Tested**: 2026-12-09
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The issue #80 symptom — every unchanged `hass` tick paying O(dataset) work to discover nothing changed — no longer reproduces: measured at the 5 000-point cap, a repeat `update()` with identical inputs costs **15.17 ms before the fix vs 0.0026 ms after (~5 800× less)**, and a work-count spy proves the skip happens *before* the alignment pass rather than at the hash. All 949 regression tests, typecheck, and lint pass; the pre-fix control fails exactly the two fix-pinning tests. **Explicit disclosure**: the assessment's literal reproduction (live HA install + browser tab profiling) was not exercised — this environment has no HA install — but the reproduction's *mechanism* (assessment steps 1–3: repeated unchanged `update()` near the cap performing alignment + the carry-forward Luxon slot loop + full-dataset `JSON.stringify`) was exercised in automated form by the benchmark in this directory, which also resolves the assessment's "no benchmark has been run" clarification with measured numbers.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Reproduction, post-fix (automated equivalent) | `TZ=UTC BENCH_LABEL=after-fix npx vitest run --config .specify/bugs/update-skip-reserialization/vitest.bench.config.ts` | pass | 5 000 points / 5 000 slots, 300 steady-state unchanged-input `update()` calls: **0.0026 ms/call**; `setOption` fired 0× (sanity) |
| Reproduction, pre-fix control | same bench with the three src files stashed (`BENCH_LABEL=before-fix`) | pass (mechanism confirmed) | **15.1663 ms/call** on HEAD — the O(n)-per-unchanged-update symptom reproduces without the fix; `git stash pop` restored the tree (identical `git diff --stat`) |
| Work-count control (skip happens before the O(n) work) | `tests/unit/echarts-renderer.test.ts` → "identical inputs: skips setOption AND the alignment pass" (`alignSeriesOnTimeline` spy) | pass | Spy proves the repeat update returns before the alignment walk — not merely at the hash; fails pre-fix |
| New / updated tests | `TZ=UTC npx vitest run tests/unit/echarts-renderer.test.ts tests/unit/now-marker.test.ts` | pass | **70/70** (64 renderer incl. 7 fast-path tests + 6 `carryForwardNowSlotKey` DST-safety tests) |
| Fails-before-fix control (test suite) | stash src → `TZ=UTC npx vitest run tests/unit/echarts-renderer.test.ts -t "Issue #80"` | pass (control behaves) | Exactly the 2 fix-pinning tests fail on HEAD ("skips setOption AND the alignment pass", "config fingerprint excludes the embedded fullTimeline/previewSeries"); the 5 render-direction pins pass pre-fix as expected; pop → 64/64 |
| Regression suite | `npm test` (`TZ=UTC vitest run`) | pass | **949/949** (78 files) = 938 baseline + 11 new; no existing test broke — incl. the pre-existing "Theme snapshot in update() hash" test, which had caught the fix's first draft |
| Lint / type-check | `npm run typecheck` → rc=0; `npm run lint` → rc=0 | pass | Both clean, no diagnostics |

## Output Excerpts

Benchmark (same harness, same inputs, only the fix differs):

```
BENCH {"label":"before-fix","points":5000,"iterations":300,"firstCallMs":49.4,"steadyTotalMs":4549.9,"steadyPerCallMs":15.1663}
BENCH {"label":"after-fix","points":5000,"iterations":300,"firstCallMs":59.2,"steadyTotalMs":0.8,"steadyPerCallMs":0.0026}
```

Pre-fix control (fix stashed — the tests catch the bug):

```
× ... > identical inputs: skips setOption AND the alignment pass (the O(n) work issue #80 is about)
× ... > config fingerprint excludes the embedded fullTimeline (identity-checked via the argument)
Test Files  1 failed (1) | Tests  2 failed | 5 passed | 57 skipped (64)
```

Gates on the restored tree:

```
Test Files  2 passed (2) | Tests  70 passed (70)     # new/updated tests
Test Files  78 passed (78) | Tests  949 passed (949) # npm test (TZ=UTC)
typecheck rc=0 · lint rc=0
```

## Residual Risks

- **Environment gap (disclosed)**: the live-HA / real-browser profiling variant of the reproduction was not run — no HA install exists in this environment. The benchmark harness is jsdom with a mocked ECharts paint path (`chartTheme` pre-set on the config, mirroring production where `buildRendererConfig` resolves it), so **absolute** ms/call is harness-dependent; the robust signals are the ~5 800× before/after ratio and the work-level spy proof. If the owner wants a production-like magnitude number, one browser profile at the cap would settle it — the assessment never ran one either (its verdict rested on code inspection, now superseded by measurement).
- **Element-level cost untouched**: `_buildRendererConfig` still rebuilds the config (locale/theme resolution) per tick outside the renderer — assessment open question (b), deliberately not in scope; the renderer-side fast path removes the dataset-proportional cost, which was the reported symptom.
- **`labels` gap persists**: `update()`'s `labels` parameter is still not part of the dedupe key (pre-existing, assessment open question (c), explicitly out of scope).
- **Hour-aggregation "today" marker** still freezes between data changes — identical to pre-fix semantics (the old hash never included `Date.now()`); documented in `fix.md`.
- The benchmark + its config are verification artifacts living in this bug directory (`update-skip.bench.ts`, `vitest.bench.config.ts`); they are deliberately excluded from `npm test` (filename matches no default include glob) and re-running them requires the stashed-HEAD step for the before-fix number.
- All verification ran against the **uncommitted** working tree on `main`; the fix, tests, and this bug directory are not yet committed.

## Recommendation

**Close — verified.** The symptom mechanism was reproduced on unfixed code (15.17 ms/call of dataset-proportional work per unchanged update at the cap), eliminated by the fix (0.0026 ms/call), pinned in both directions by 13 new tests (2 of which fail pre-fix), and the full gate is green (949/949, typecheck, lint). Suggested owner sequence: review the uncommitted diff → commit → close issue #80 (optionally noting the measured before/after). The assessment's open question (a) — "is a quick benchmark wanted?" — is answered by this report's numbers; (b) and (c) remain owner scope decisions.
