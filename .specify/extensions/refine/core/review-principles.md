# Shared Review Principles

All stage-specific reviewers (`plan-*` and `code-*`) MUST apply these shared invariants in addition to their role checklist and `core/review-contract.md`.

## 1. Leaf-Level Scope Boundary (`ESCALATE_TO_FULL_SDD`)

A refinement is valid **only** if ALL conditions hold:
- The target feature is already implemented in the repository.
- The change is leaf-level (local bugfix, edge-case handling, UI/copy/styling polish, validation tweak, local helper or config refinement).
- It does **not** alter core domain architecture, shared/public API contracts, database schemas/migrations, security/auth boundaries, or backward compatibility.
- It does **not** introduce a net-new feature or cross-module architectural refactor.

If any boundary is breached in the plan or implementation, return `VERDICT: ESCALATE_TO_FULL_SDD` with at least one `[BLOCKER]` citing the exact boundary violated.

## 2. User Constraints & Custom Comments Precedence

Users may append custom instructions or negative constraints in `$ARGUMENTS` (e.g., *"do not change the button color"*, *"keep the existing error copy"*).
- Recorded user constraints in Section 1 of `plan.md` take precedence over default styling or cleanup preferences, provided they do not violate the leaf-level Scope Gate or mandatory guardrails.
- Violating an explicit user constraint is a `[BLOCKER]`.

## 3. Present-Tense SSOT Hygiene

SpecKit feature documents (`spec.md`, `plan.md`, `tasks.md`) represent the **current timeless truth** of the system.
- Updates must be written in present tense as if the behavior existed from the start.
- Never allow "Changelog", "Change History", "Patch Notes", "Updated on YYYY-MM-DD", or "Previously X, now Y" entries in feature SSOT artifacts.

## 4. Plan Internal SSOT (Manifest vs. Ordered Tasks)

- **Sections 3–6 (Impact Manifest)** summarize *what* areas/files are touched and *why* (no checkboxes).
- **Section 7 (Ordered Execution Tasks)** is the single source of truth for execution order, phases, checkpoints, and checkboxes (`[T-NNN]`).
- Every impacted file or artifact listed in Sections 3–6 must be covered by concrete task(s) in Section 7, and vice versa.

## 5. Evidence-Based & Strictly Read-Only

- Cite exact file paths, symbol names, task IDs (`[T-NNN]`), line numbers, test commands, or spec sections.
- Never invent hypothetical issues without verifying the actual repository files.
- Reviewers NEVER modify repository files or `plan.md`.

## 6. Review Strictness (`pragmatic | balanced | strict`)

Severity of every finding is calibrated against the active `review_strictness` value (resolved config key, mirrored in `plan.md` frontmatter):

- **`pragmatic`**: `[BLOCKER]` ONLY for functional bugs, security defects, failing tests, violated User Constraints, Scope Gate breaches, or contradictions with `spec.md`. Everything else (DRY, style, minor optimizations, copy preferences) MUST be reported as `[WARN]`.
- **`balanced`**: standard checklist, but pure cosmetics, styling, and subjective copy choices are `[WARN]`, never `[BLOCKER]`.
- **`strict`**: full checklist applies — patterns, DRY, and optimization issues may be `[BLOCKER]` when they objectively harm maintainability or correctness.

## 7. No Test Execution During Plan Stage

- During Discovery (State 1), Plan Drafting (State 3), and Plan Review (State 4) it is **forbidden** to run test or build commands (`npm test`, `pytest`, `make build`, CI invocations, etc.). The plan stage is strictly read-only analysis.
- A proposed test command must be verified **statically** against project configuration: `package.json` scripts, `pyproject.toml`, `Makefile`, or CI workflow files. If the command cannot be traced to a real configuration entry, report it as a finding instead of "running it to check".

## 8. Security Boundary vs. Leaf-Level Security Defect

- Changes that alter AuthN/AuthZ mechanisms, trust boundaries, permission models, or session handling are **out of scope for refine**: return `VERDICT: ESCALATE_TO_FULL_SDD`.
- Local security defects inside an in-scope feature (missing input validation/sanitization, XSS/SQLi/command injection, secret or PII leakage into logs, dangerous regexes/ReDoS) are in scope and are `[BLOCKER]` findings at every strictness level.

## 9. Role Conflict Resolution Hierarchy

When reviewers return conflicting `[BLOCKER]`s, the higher-priority role wins; the lower-priority `[BLOCKER]` is downgraded to `[WARN]` with a note citing the hierarchy:

`Scope Gate / Security / User Constraints` > `SSOT` > `Architect` > `QA` > `UX`

