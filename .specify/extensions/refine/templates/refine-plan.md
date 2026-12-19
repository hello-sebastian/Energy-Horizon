---
slug: "{{SLUG}}"
created_at: "{{CREATED_AT}}"
feature_dir: "{{FEATURE_DIR}}"
profile: "{{PROFILE}}"
artifacts_location: "{{ARTIFACTS_LOCATION}}"
review_strictness: "{{STRICTNESS}}"
ux_review: "{{UX_REVIEW}}"
status: drafting
plan_review_iter: 0
impl_review_iter: 0
approved_by: null
---

# Refinement Plan: {{SLUG}}

## 1. Scope Check & User Constraints

- **Decision:** `IN_SCOPE`
- **Target Feature:** `{{FEATURE_DIR}}`
- **Rationale:** <!-- Explain why this change is a leaf-level post-implementation refinement and does not alter core modules, domain logic, backward compatibility, or data contracts. -->
- **User Constraints & Exclusions:** <!-- List explicit custom instructions/exclusions from $ARGUMENTS (e.g., "Do not change button color"), or write `None`. -->

## 2. Diagnosis, Target State, Context and Research

- **Root Cause:** <!-- Exact cause of the issue or discrepancy verified against the codebase. -->
- **Target State:** <!-- Clear, unambiguous, testable description of the desired behavior after refinement. -->
- **Affected Touch-Points:** <!-- Exact files, components, functions, and documentation sections. -->
- **Repository Patterns & Conventions:** <!-- Local patterns, helpers, styling rules, and test conventions to reuse. -->

## 3. Code Impact Manifest

<!-- Concise summary of source files touched and WHY (no checkboxes here — execution tracking lives solely in Section 7). -->
- `path/to/file` — <!-- Brief impact summary -->

## 4. Test Impact Manifest

<!-- Concise summary of test files touched and the exact runnable test command (no checkboxes here). -->
- `path/to/test_file` — <!-- Existing tests updated / new edge-case tests added -->
- **Test Command:** `<exact runnable test command>`

## 5. SpecKit SSOT Impact Manifest

<!-- Concise summary of present-tense SSOT updates (no changelog/patch notes, no checkboxes here). -->
- `{{FEATURE_DIR}}/spec.md` (`<Section Name>`) — <!-- Present-tense update or `Unaffected: <reason>` -->
- `{{FEATURE_DIR}}/plan.md` (`<Section Name>`) — <!-- Present-tense update or `Unaffected: <reason>` -->
- `{{FEATURE_DIR}}/tasks.md` (`<Section Name>`) — <!-- Refinement task entry in present tense -->

## 6. User Documentation Impact Manifest

<!-- Concise summary of user-facing docs impacted (no checkboxes here). -->
- `README.md` / `docs/...` — <!-- Update summary or `Unaffected: <reason>` -->

## 7. Ordered Execution Tasks

<!-- Single Source of Truth for execution order and checkboxes.
     Rules:
     - One atomic, single-purpose goal per task (no "task bags").
     - Group into Phases (### Phase N: ...) with checkpoints when dependency order spans multiple steps.
     - Use [P] only for tasks that can safely execute in parallel within the same phase.
     - Category tags: [CODE], [TEST], [SPEC], [DOC].
     - Skip unaffected items with: `- [-] **[T-NNN]** [TAG] SKIPPED: <reason>`. -->

### Phase 1: Code Implementation *(Checkpoint: code builds/lints cleanly and meets Target State)*

- [ ] **[T-001]** `[CODE]` `path/to/file` — <!-- Atomic single-purpose change + concrete acceptance criterion. -->

### Phase 2: Tests & Verification *(Checkpoint: exact test command passes cleanly)*

- [ ] **[T-002]** `[TEST]` `path/to/test_file` — <!-- Add/update focused test cases covering Target State and edge cases. -->
- [ ] **[T-003]** `[TEST]` Run `<exact runnable test command>` and record raw output in `## Execution Log`.

### Phase 3: SSOT & Documentation Synchronization *(Checkpoint: zero code-to-spec drift, no patch notes)*

- [ ] **[T-004]** `[SPEC]` `{{FEATURE_DIR}}/spec.md` (`<Section Name>`) — <!-- Present-tense update reflecting Target State. -->
- [ ] **[T-005]** `[SPEC]` `{{FEATURE_DIR}}/plan.md` (`<Section Name>`) — <!-- Present-tense update, or mark `- [-] **[T-005]** [SPEC] SKIPPED: <reason>`. -->
- [ ] **[T-006]** `[SPEC]` `{{FEATURE_DIR}}/tasks.md` (`<Section Name>`) — <!-- Record and check off refinement task in present tense. -->
- [ ] **[T-007]** `[DOC]` `README.md` / `docs/...` — <!-- Update user docs, or mark `- [-] **[T-007]** [DOC] SKIPPED: <reason>`. -->

## Execution Log

- **Tests Run:** _Pending_
- **Deviations from Plan:** _None_
- **Review & Escalation Notes:** _None_
