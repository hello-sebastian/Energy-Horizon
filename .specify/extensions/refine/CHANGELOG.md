# Changelog

## [0.4.0] - 2026-12-18

### New commands
- **`speckit.refine` (generic entry)** — respects `defaults.profile` from `refine.yml` (falls back to `standard`); the profile-specific commands keep winning over it. Registered canonically as `speckit.refine.default` with `speckit.refine` as an alias (the Spec Kit CLI requires three-segment names).
- **`speckit.refine.config`** — inspect and change the effective configuration from chat: interactive table (option / value / source / allowed values), one-liner `set key=value [--global]`, and validated paste-your-own-YAML flow (`--validate-file` before anything is overwritten).
- **`speckit.refine.resume`** — resume an interrupted refinement from `plan.md`: shows status, clickable plan link, remaining tasks, and continues the engine exactly at the mapped next state.

### Configuration resolver rewritten (`scripts/resolve_config.py`)
- Four-level precedence: built-in → user `refine.yml` → project `.specify/refine.yml` → CLI flags.
- **Strict flag parsing:** only tokens with a `--` prefix are flags; bare words (`quick`, `serial`, `profile=guest`, …) are always part of the task description and preserved verbatim.
- New flags: `--slug`, `--strictness`, `--ux-review`, `--artifacts-location`, plus `--profile-explicit` so default-profile YAML cannot leak into explicit profile commands.
- New subcommands: `--inspect` (effective config with per-key sources), `--set KEY=VALUE` (comment-preserving scalar edits; list keys like `ux_paths` are rejected with a pointer to the YAML block), `--validate-file`, `--resolve-hooks` (deterministic hook resolution from `.specify/extensions.yml`).

### Workspace lifecycle (`scripts/workspace.py`)
- Two-layer layout: durable artifacts under `specs/<feature>/refines/<date>-<slug>/` (default, `specs-feature`) or `.specify/refines/<slug>/` (`specify-hidden`); disposable run state under `.specify/refines-tmp/<slug>/` (auto-gitignored, always deleted).
- Automatic repo-unique slugs with `-2`, `-3`, … suffixes.
- New commands: `validate-review`, `summarize-reviews` (blocker table + `APPROVED (from iter K)` inheritance), `check-stagnation` (exact / ID / Jaccard ≥ 0.65), `verify-checked`, `resume-info`, `snapshot`, `rollback` (byte-level restore; **never** `git checkout`, so uncommitted work survives).

### Guardrails (`scripts/guardrails.py`)
- `check-plan-only` now derives allowed paths from the workspace location (`--tmp-dir` aware).
- `check-ssot` scans only lines added since `HEAD` (no more false positives from pre-existing docs) and detects more inline changelog phrasings.

### Review system
- **Calibrated severity** (`review_strictness: pragmatic | balanced | strict`): reviewers block only on real defects at the active tier; style nits are `[WARN]`s.
- **Conditional UX reviewer:** new `roles/plan-ux.md` + `roles/code-ux.md` join a stage automatically (`ux_review: auto | always | never`, tunable `ux_paths`).
- **Conditional Security Check** in architect/unified reviewers when a change touches auth, parsing, I/O, or external data.
- **Delta Discipline:** from iteration 2, reviewers receive the previous review and flag only changes since it; untouched approvals carry over.
- Plan stage forbids test/build execution entirely; conflicting blockers resolve via a documented conflict hierarchy (`core/review-principles.md` §9).

### Engine (`core/engine.md`)
- v0.4.0-: read-only discovery with shared-code handling, script-resolved hooks, UX trigger, `STRICTNESS` / `PREVIOUS_REVIEW` context, `validate-review` after every review, selective retry, pre-edit `snapshot` + rollback offer, per-location retention, clickable plan links and deterministic review summaries in every report.

### Docs
- README: new commands, new repo tree (`specs/<feature>/refines/` + `.specify/refines-tmp/`), full flag table, security/UX/strictness competence notes, dot→hyphen slash-command mapping note.

## [0.3.0-beta] - 2026-12-07

### Stage-Specific Reviewer Roles (8 roles + shared principles)
- Split the 4 dual-purpose reviewer roles (`architect`, `qa`, `ssot`, `unified`) into **8 dedicated stage-specific roles** backed by a single shared rule file (`core/review-principles.md`):
  - **Plan Review (`STAGE: plan`):** `roles/plan-architect.md`, `roles/plan-qa.md`, `roles/plan-ssot.md`, `roles/plan-unified.md` — focused on root-cause diagnosis, clear Target State, project context, atomic single-purpose tasks (no "task bags"), dependency ordering/phases, testability, and SSOT readiness.
  - **Code Review (`STAGE: impl`):** `roles/code-architect.md`, `roles/code-qa.md`, `roles/code-ssot.md`, `roles/code-unified.md` — focused on task fidelity (`[T-NNN]`), goal achievement, optimal design/coding patterns, DRY/duplication checks, bug scanning (typos to architecture), optimization, raw test evidence, and zero code-to-spec drift.
- `plan-unified` and `code-unified` cover all competencies of the corresponding specialist roles in a concise rubric for `quick` and `standard` profiles.

### Plan Architecture: Impact Manifest + Phased Ordered Tasks
- Updated `templates/refine-plan.md` to 7 sections with strict internal SSOT:
  - **Section 1:** Scope Check & explicit **User Constraints & Exclusions** (preserving custom comments from `$ARGUMENTS`).
  - **Section 2:** Diagnosis, **Target State**, Context and Research.
  - **Sections 3–6:** Concise Impact Manifests (`Code`, `Test`, `SpecKit SSOT`, `User Documentation`) without duplicate checkboxes.
  - **Section 7:** **Ordered Execution Tasks** (`tasks.md` style) grouped into Phases with checkpoints, unique `[T-NNN]` IDs, optional `[P]` parallel markers, and `[CODE]`/`[TEST]`/`[SPEC]`/`[DOC]` category tags.
- Enhanced `scripts/workspace.py verify-checked` to detect duplicate `[T-NNN]` task IDs, report phase counts, and reject empty checklists.

## [0.2.0] - 2026-12-07

### Changed

- **Breaking:** Replaced the planning-only `speckit.refine.plan` command with
  profile-based commands sharing one orchestration engine:
  `speckit.refine.quick`, `speckit.refine.standard`, and
  `speckit.refine.careful`.
- **Breaking:** Lifecycle hooks renamed from `hooks.before_refine` /
  `hooks.after_refine` to `before_refine_plan`, `after_refine_plan`,
  `before_refine_implement`, and `after_refine_implement`.

### Added

- Deterministic guardrail scripts (`scripts/resolve_config.py`,
  `scripts/workspace.py`, `scripts/guardrails.py`) with unit tests (`tests/`).
- Isolated plan artifacts in `.specify/refines/<date>-<slug>/` with a
  checkbox workflow (`templates/refine-plan.md`).
- Specialist reviewer roles (`roles/`) and a shared review contract
  (`core/review-contract.md`).
- Orchestration state machine (`core/engine.md`) with scope gate, review
  loops, stagnation detection, and escalation protocol.
- Configuration cascade (`templates/refine.yml.example`) with CLI flags such
  as `--only-plan`, `--auto-approve`, review modes, and iteration limits.

## [0.1.0] - 2026-12-07

### Added

- Initial release of the `refine` extension for Spec Kit.
- `speckit.refine.plan` command: diagnoses post-implementation discrepancies
  and produces a Modification Plan for user approval (planning-only; never
  edits files). Includes an architectural safety check that rejects major
  changes and recommends the full SpecKit cycle instead.
- Checks `.specify/extensions.yml` for `hooks.before_refine` and
  `hooks.after_refine` entries.