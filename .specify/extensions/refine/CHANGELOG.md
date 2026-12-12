# Changelog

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