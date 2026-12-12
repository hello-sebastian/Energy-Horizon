# SpecKit Refine — Orchestration Engine (v0.3.0-beta)

You are executing the **SpecKit Refine** workflow for post-implementation, leaf-level refinements.
Follow every state transition strictly and in order. Never skip deterministic script checks.

Let `<EXT_ROOT>` be the root directory of this extension (the directory containing `extension.yml`, `core/`, `roles/`, `scripts/`, `templates/`).

---

## State 0: Bootstrap & Configuration Resolution

1. Run the configuration resolver script with the command's default profile (`<DEFAULT_PROFILE>`) and raw `$ARGUMENTS` (always use `--args=...` with `=` so leading hyphens in flags are preserved):
   ```bash
   python3 "<EXT_ROOT>/scripts/resolve_config.py"      --default-profile "<DEFAULT_PROFILE>"      --user-config "$HOME/.specify/refine.yml"      --project-config ".specify/refine.yml"      --args="<RAW_ARGUMENTS>"
   ```
2. Parse the JSON output:
   - If `"ok": false`, STOP immediately, report `"error"`, and suggest valid flags.
   - If `"task_description"` is empty, ask the user for the refinement description and wait.
   - Note that `"task_description"` preserves all custom user instructions and constraints (e.g., *"do not change the button color"*). Treat explicit user constraints as high-priority requirements unless they conflict with the Scope Gate or mandatory guardrails.
3. Display the resolved configuration in a single status line:
   `> <summary_line>`
   Display any items in `"warnings"` immediately below it.
4. Store the resolved config values in working memory:
   - `profile`, `only_plan`, `auto_approve`, `reviews`, `subagents`, `artifacts_retention`
   - `effective_max_plan_review`, `effective_max_implementation_review`

---

## State 1: Discovery & Scope Gate (Read-Only)

**STRICT RULE: Do NOT create or modify any repository file during State 1.**

1. Locate the target SpecKit feature directory under `specs/` (or `.specify/feature.json` / project feature index) matching the refinement request. Read its `spec.md`, `plan.md`, `tasks.md`, and `.specify/memory/constitution.md` (if present).
2. Inspect the relevant repository source files, tests, and user docs to diagnose the exact root cause, target state, and blast radius.
3. Evaluate the **Scope Gate**:
   - **`IN_SCOPE`** only if ALL conditions hold:
     - Target feature is already implemented.
     - Change is leaf-level (local bugfix, edge-case fix, UI/copy/styling polish, validation tweak, local config/UX refinement).
     - Does NOT alter core domain architecture, shared/public API contracts, database schemas/migrations, security/auth boundaries, or backward compatibility.
     - Does NOT introduce a net-new feature requiring full specification.
   - **`OUT_OF_SCOPE`** if ANY condition fails.
4. If **`OUT_OF_SCOPE`**:
   - Do NOT initialize a refine workspace or edit any files.
   - Report the exact boundary violated and recommend running the full SpecKit workflow (`/speckit-specify` -> `/speckit-plan` -> `/speckit-tasks` -> `/speckit-implement`).
   - **STOP.**

---

## State 2: Workspace Initialization & Hook (`before_refine_plan`)

1. If `.specify/extensions.yml` defines enabled hooks under `hooks.before_refine_plan`, process them according to SpecKit hook rules (report YAML parse errors explicitly, skip hooks with non-empty `condition`, replace `.` with `-` in command invocations, e.g. `speckit.git.commit` -> `/speckit-git-commit`, and execute mandatory hooks before continuing).
2. Initialize the isolated workspace and git baseline:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" init      --repo-root "."      --template "<EXT_ROOT>/templates/refine-plan.md"      --slug "<short-kebab-slug>"      --feature-dir "<FEATURE_DIR>"      --profile "<profile>"
   ```
3. Record `<WORKSPACE_DIR>`, `<PLAN_PATH>`, and `<REVIEWS_DIR>` from the JSON output.

---

## State 3: Drafting the Refinement Plan (Plan-Artifact-Only)

**STRICT RULE: Only `<PLAN_PATH>` may be edited during States 3 and 4.**

1. Populate all **7 sections** of `<PLAN_PATH>` while respecting internal plan SSOT (no duplicate checkboxes between the Impact Manifest and Ordered Execution Tasks):
   - **Section 1 (Scope Check & User Constraints):** Decision `IN_SCOPE`, target feature, concrete rationale, and explicit **User Constraints & Exclusions** extracted from `task_description`.
   - **Section 2 (Diagnosis, Target State, Context and Research):** Verified root cause, unambiguous **Target State**, exact file/symbol touch-points, and observed repo patterns/conventions to reuse.
   - **Section 3 (Code Impact Manifest):** Concise file-level manifest of source edits and rationale (no checkboxes).
   - **Section 4 (Test Impact Manifest):** Concise manifest of test files/cases and the exact runnable test command (no checkboxes).
   - **Section 5 (SpecKit SSOT Impact Manifest):** Concise manifest of present-tense updates to `spec.md`, `plan.md`, and `tasks.md` (no checkboxes, no changelog/patch notes).
   - **Section 6 (User Documentation Impact Manifest):** Concise manifest of affected user docs or `Unaffected: <reason>` (no checkboxes).
   - **Section 7 (Ordered Execution Tasks):** Single source of truth for execution checkboxes, modeled on `tasks.md`:
     - Group tasks into logical **Phases** (`### Phase N: ... *(Checkpoint: ...)*`) whenever dependency order spans multiple steps.
     - Assign unique sequential IDs (`- [ ] **[T-001]**`, `- [ ] **[T-002]**`, ...), optional `[P]` marker for truly parallel tasks within a phase, and category tag (`[CODE]`, `[TEST]`, `[SPEC]`, `[DOC]`).
     - Keep every task atomic and single-purpose (no "task bags") with a concrete acceptance criterion, or mark unaffected deliverables as `- [-] **[T-NNN]** [TAG] SKIPPED: <reason>`.
2. Run the Plan-Artifact-Only guardrail:
   ```bash
   python3 "<EXT_ROOT>/scripts/guardrails.py" check-plan-only      --repo-root "."      --workspace "<WORKSPACE_DIR>"
   ```
   If `"ok": false`, revert any unauthorized file modifications immediately before proceeding.

---

## State 4: Plan Review Loop (Stage-Specific `plan-*` Reviewers)

Skip the review loop if `effective_max_plan_review == 0` (still run `after_refine_plan` hook before State 5).

1. Select **plan-stage** reviewer roles based on `profile`:
   - `quick` or `standard`: `["plan-unified"]` -> `roles/plan-unified.md`
   - `careful`: `["plan-architect", "plan-qa", "plan-ssot"]` -> `roles/plan-architect.md`, `roles/plan-qa.md`, `roles/plan-ssot.md`
2. Set `iter = 1`. While `iter <= effective_max_plan_review`:
   a. Bump iteration counter in frontmatter:
      ```bash
      python3 "<EXT_ROOT>/scripts/workspace.py" set-status         --plan "<PLAN_PATH>" --status "plan_review" --bump-plan-iter
      ```
   b. Run selected `plan-*` reviewer(s) for `STAGE: plan`, `ITERATION: <iter>`:
      - Respect `subagents`:
        - `serial`: invoke one reviewer at a time sequentially.
        - `parallel`: if the runtime supports concurrent subagents, invoke all selected reviewers in parallel; otherwise fall back to serial execution and note it.
      - Each reviewer reads `core/review-contract.md`, `core/review-principles.md`, its `roles/<role>.md` file, `<PLAN_PATH>`, target SSOT files, and relevant code files (strictly read-only).
      - Save each reviewer's output to `<REVIEWS_DIR>/plan-iter-<iter>-<role>.md`.
   c. Aggregate verdicts across all reviewers in this iteration:
      - **Any `ESCALATE_TO_FULL_SDD`**: Set plan status to `escalated`, present the blocker(s), recommend full SpecKit SDD workflow, and **STOP**.
      - **All `APPROVED`**: Set plan status to `plan_approved` and exit the review loop.
      - **Any `CHANGES_REQUESTED`**:
        1. Run stagnation check:
           ```bash
           python3 "<EXT_ROOT>/scripts/workspace.py" check-stagnation              --reviews-dir "<REVIEWS_DIR>" --stage plan --current-iter <iter>
           ```
        2. If `"stagnated": true` OR `iter == effective_max_plan_review`:
           - Set status to `needs_human_decision`.
           - Present the unresolved `[BLOCKER]` items clearly and ask the user or parent agent whether to: (a) revise with guidance, (b) override and proceed, or (c) escalate to full SDD. **WAIT for input.**
        3. Otherwise, address every `[BLOCKER]` in `<PLAN_PATH>` (keeping Sections 3–6 and Section 7 synchronized), re-run `guardrails.py check-plan-only`, increment `iter`, and repeat.
3. Run `hooks.after_refine_plan` if configured in `.specify/extensions.yml`.

---

## State 5: Plan Gate (`only-plan` / Approval Gate)

1. Run `guardrails.py check-plan-only` one final time to guarantee zero code edits occurred before approval.
2. Present a concise summary of `<PLAN_PATH>` (scope, user constraints, target state, phases/tasks `[T-001..T-NNN]`, test command, SSOT/doc impact, and plan review outcome).
3. Branch on configuration:
   - **If `only_plan == true`**:
     - Update status to `plan_completed_only_plan`.
     - Provide the path `<PLAN_PATH>` and **STOP**.
   - **If `auto_approve == true`** AND plan was `IN_SCOPE` AND plan review did not end in `needs_human_decision`/`escalated`:
     - Run:
       ```bash
       python3 "<EXT_ROOT>/scripts/workspace.py" set-status          --plan "<PLAN_PATH>" --status "approved" --approved-by "auto-approve"
       ```
     - Proceed directly to State 6.
   - **Otherwise (default human gate)**:
     - Ask the user to approve `<PLAN_PATH>` (or request edits / abort). **WAIT for explicit approval.**
     - Once approved, run:
       ```bash
       python3 "<EXT_ROOT>/scripts/workspace.py" set-status          --plan "<PLAN_PATH>" --status "approved" --approved-by "user"
       ```

---

## State 6: Implementation & Verification

1. Run `hooks.before_refine_implement` if configured in `.specify/extensions.yml`.
2. Set plan status to `implementing`.
3. Execute **Section 7 (`Ordered Execution Tasks`)** of `<PLAN_PATH>` strictly phase-by-phase and task-by-task (`[T-001]`, `[T-002]`, ...) while honoring all User Constraints in Section 1:
   - Tasks marked `[P]` within the same phase may be executed together if independent; otherwise execute strictly in listed order.
   - Verify each **Phase Checkpoint** before advancing to the next phase.
   - **`[CODE]` tasks:** Apply each atomic edit reusing existing repo patterns without code duplication. Check off `- [x]` immediately after completion.
   - **`[TEST]` tasks:** Add/update focused tests, run the exact test command(s), and paste the concise raw test output (command, exit code, pass/fail summary) into `## Execution Log` under **Tests Run**. Check off `- [x]` only after tests pass.
   - **`[SPEC]` tasks:** Update `spec.md`, `plan.md`, and `tasks.md` in **present tense** as timeless system truth. Never add changelogs, revision history, or patch notes. Check off `- [x]` (or `- [-] ... SKIPPED: <reason>`).
   - **`[DOC]` tasks:** Update affected user docs or verify `- [-] ... SKIPPED: <reason>`.
   - Log any justified deviations under **Deviations from Plan** in `## Execution Log`.
4. Run mandatory deterministic checks:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" verify-checked --plan "<PLAN_PATH>"
   python3 "<EXT_ROOT>/scripts/guardrails.py" check-ssot --feature-dir "<FEATURE_DIR>"
   ```
   - Fix any unchecked items, duplicate task IDs, missing skip reasons, or SSOT violations before moving to State 7.

---

## State 7: Implementation Review Loop (Stage-Specific `code-*` Reviewers)

Skip this state if `effective_max_implementation_review == 0`.

1. Select **code-stage** reviewer roles based on `profile`:
   - `quick` or `standard`: `["code-unified"]` -> `roles/code-unified.md`
   - `careful`: `["code-architect", "code-qa", "code-ssot"]` -> `roles/code-architect.md`, `roles/code-qa.md`, `roles/code-ssot.md`
2. Set `iter = 1`. While `iter <= effective_max_implementation_review`:
   a. Bump iteration counter:
      ```bash
      python3 "<EXT_ROOT>/scripts/workspace.py" set-status         --plan "<PLAN_PATH>" --status "impl_review" --bump-impl-iter
      ```
   b. Invoke selected `code-*` reviewer(s) for `STAGE: impl`, `ITERATION: <iter>` (respecting `subagents: serial | parallel`).
      - Each reviewer reads `core/review-contract.md`, `core/review-principles.md`, its `roles/<role>.md` file, `<PLAN_PATH>`, `git diff`, `<FEATURE_DIR>/*.md`, and `Execution Log` (strictly read-only).
      - Save each output to `<REVIEWS_DIR>/impl-iter-<iter>-<role>.md`.
   c. Aggregate verdicts:
      - **Any `ESCALATE_TO_FULL_SDD`**: Set status to `escalated`, report the architectural breach, and **STOP** for user guidance.
      - **All `APPROVED`**: Exit the loop and proceed to State 8.
      - **Any `CHANGES_REQUESTED`**:
        1. Run stagnation check:
           ```bash
           python3 "<EXT_ROOT>/scripts/workspace.py" check-stagnation              --reviews-dir "<REVIEWS_DIR>" --stage impl --current-iter <iter>
           ```
        2. If `"stagnated": true` OR `iter == effective_max_implementation_review`:
           - Set status to `needs_human_decision`.
           - Report unresolved `[BLOCKER]` items and pause for user or parent-agent decision. **STOP.**
        3. Otherwise, fix every `[BLOCKER]` in code/tests/docs, re-run the test suite (updating `Execution Log`), re-run `verify-checked` and `check-ssot`, increment `iter`, and repeat.

---

## State 8: Finalization, Hooks & Artifact Retention

1. Set plan status to `completed`:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" set-status      --plan "<PLAN_PATH>" --status "completed"
   ```
2. Run `hooks.after_refine_implement` if configured in `.specify/extensions.yml`.
3. Apply `artifacts_retention`:
   - `keep`: Leave `<WORKSPACE_DIR>` intact (already gitignored under `.specify/refines/`).
   - `cleanup`: Remove `<WORKSPACE_DIR>` after summarizing results.
4. Output a concise final report listing:
   - Completed phases/tasks (`[T-001..T-NNN]`) and modified code, test, SSOT, and user documentation files
   - Test command executed and pass status
   - Review iterations completed (`plan-*` / `code-*`) and any non-blocking `[WARN]` notes
   - Workspace status (`kept at <WORKSPACE_DIR>` or `cleaned up`)
