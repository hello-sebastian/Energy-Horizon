# Review Output Contract

Every reviewer (whether running as an isolated subagent or sequential persona pass) MUST follow `core/review-principles.md` and produce output adhering strictly to this contract. Save each review to:

`<WORKSPACE_DIR>/reviews/<stage>-iter-<N>-<role>.md`

Where:
- `<stage>` is `plan` or `impl`
- `<N>` is the 1-based iteration integer (`1`, `2`, ...)
- `<role>` is one of:
  - Stage `plan`: `plan-unified`, `plan-architect`, `plan-qa`, `plan-ssot`, `plan-ux`
  - Stage `impl`: `code-unified`, `code-architect`, `code-qa`, `code-ssot`, `code-ux`

## Mandatory Output Format

```markdown
VERDICT: APPROVED | CHANGES_REQUESTED | ESCALATE_TO_FULL_SDD
ROLE: <plan-unified | plan-architect | plan-qa | plan-ssot | plan-ux | code-unified | code-architect | code-qa | code-ssot | code-ux>
STAGE: <plan | impl>
ITERATION: <N>

### Blockers
- [BLOCKER] [ID: <short-kebab-id>] `<file-or-task-id>` — <Concrete defect and exact remediation required.>

### Warnings
- [WARN] [ID: <short-kebab-id>] `<file-or-task-id>` — <Minor observation or non-blocking improvement.>

### Notes
<Brief 1-3 sentence rationale justifying the verdict.>
```

## Strict Rules

1. **Verdict Semantics:**
   - `APPROVED`: Zero `[BLOCKER]` items. Warnings alone MUST NOT prevent approval.
   - `CHANGES_REQUESTED`: One or more `[BLOCKER]` items exist, and the change remains within leaf-level refinement scope.
   - `ESCALATE_TO_FULL_SDD`: The proposed plan or implementation violates leaf-level boundaries (alters core domain logic, breaks backward compatibility, modifies public API/DB/data contracts, spans cross-cutting architecture, or introduces a net-new feature). MUST include at least one `[BLOCKER]` explaining the boundary breach.
2. **Empty Sections:** If there are no Blockers or Warnings, write `- None` under that heading. Never omit the headings.
3. **Line Format for Blockers:** Every blocker MUST start on its own line with `- [BLOCKER] [ID: <short-kebab-id>]` so deterministic stagnation checks (`workspace.py check-stagnation`) can compare blockers across iterations.
4. **Stage Discipline:**
   - `plan-*` reviewers evaluate plan quality, diagnosis, target state, task atomicity/ordering, and scope — do NOT micromanage line-by-line code implementation details.
   - `code-*` reviewers verify implementation fidelity against `[T-NNN]` tasks, code quality, patterns, duplication, bugs, optimization, tests, and SSOT sync — do NOT re-litigate approved plan direction unless a scope breach or hidden defect is uncovered.
5. **No File Edits by Reviewers:** Reviewers are strictly read-only. Never modify repository files or `plan.md`.
6. **Delta Discipline (Iteration ≥ 2):** In iteration 2 and every later iteration, the reviewer verifies **primarily** the closure of the previous iteration's `[BLOCKER]`s and the diff introduced by the fixes. Do NOT raise new cosmetic blockers on code that was not touched by the remediation; cosmetic observations on unchanged code are `[WARN]` at most (and `[WARN]`-only under `pragmatic`/`balanced` per `core/review-principles.md` §6).
