# SpecKit Refine — Orchestration Engine (v0.4.0-beta)

You are executing the **SpecKit Refine** workflow for post-implementation, leaf-level refinements.
Follow every state transition strictly and in order. Never skip deterministic script checks.

Let `<EXT_ROOT>` be the root directory of this extension (the directory containing `extension.yml`, `core/`, `roles/`, `scripts/`, `templates/`).

---

## State 0: Bootstrap & Configuration Resolution

1. Run the configuration resolver script with the command's default profile (`<DEFAULT_PROFILE>`) and raw `$ARGUMENTS` (always use `--args=...` with `=` so leading hyphens in flags are preserved):
   ```bash
   python3 "<EXT_ROOT>/scripts/resolve_config.py"      --default-profile "<DEFAULT_PROFILE>"      --user-config "$HOME/.specify/refine.yml"      --project-config ".specify/refine.yml"      --args="<RAW_ARGUMENTS>"
   ```
   When this engine is invoked from the `quick`, `standard`, or `careful` commands, ALSO pass `--profile-explicit` (their `<DEFAULT_PROFILE>` is an explicit user choice). The generic `/speckit.refine` entry does NOT pass it, so `defaults.profile` from `refine.yml` takes effect there.
2. Parse the JSON output:
   - If `"ok": false`, STOP immediately, report `"error"`, and suggest valid flags.
   - If `"task_description"` is empty, ask the user for the refinement description and wait.
   - Note that `"task_description"` preserves all custom user instructions and constraints (e.g., *"do not change the button color"*). Treat explicit user constraints as high-priority requirements unless they conflict with the Scope Gate or mandatory guardrails.
3. Display the resolved configuration in a single status line:
   `> <summary_line>`
   Display any items in `"warnings"` immediately below it.
4. Store the resolved config values in working memory:
   - `profile`, `only_plan`, `auto_approve`, `reviews`, `subagents`, `artifacts_retention`
   - `artifacts_location`, `review_strictness`, `ux_review`, `ux_paths`
   - `effective_max_plan_review`, `effective_max_implementation_review`
   - Top-level `slug` and `slug_source` from the resolver output (use `slug` for workspace initialization)

---

## State 1: Discovery & Scope Gate (Read-Only)

**STRICT RULE: Do NOT create or modify any repository file during State 1. Do NOT run test or build commands — Discovery is strictly read-only analysis (see `core/review-principles.md` §7).**

1. Locate the target SpecKit feature directory under `specs/` (or `.specify/feature.json` / project feature index) matching the refinement request. Read its `spec.md`, `plan.md`, `tasks.md`, and `.specify/memory/constitution.md` (if present).
2. Inspect the relevant repository source files, tests, and user docs to diagnose the exact root cause, target state, and blast radius.
   - **Shared code:** if the fix touches code shared by multiple features (e.g., `src/shared/`, `src/utils/`, common helpers), designate the primary `<FEATURE_DIR>` for the workspace and list the ADDITIONAL affected `spec.md` files in Section 5 of the plan. If the change would break contracts BETWEEN modules (not just within one feature), treat it as `OUT_OF_SCOPE` and escalate to full SDD.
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

1. Resolve `before_refine_plan` hooks deterministically instead of parsing `.specify/extensions.yml` by hand:
   ```bash
   python3 "<EXT_ROOT>/scripts/resolve_config.py" --resolve-hooks      --extensions-file ".specify/extensions.yml" --event "before_refine_plan"
   ```
   Execute each returned slash command per SpecKit hook rules (report YAML parse errors explicitly; hooks whose entries carry a non-empty `condition` are skipped; mandatory hooks run before continuing).
2. Initialize the isolated workspace and git baseline:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" init      --repo-root "."      --template "<EXT_ROOT>/templates/refine-plan.md"      --slug "<slug>"      --feature-dir "<FEATURE_DIR>"      --profile "<profile>"      --artifacts-location "<artifacts_location>"      --strictness "<review_strictness>"      --ux-review "<ux_review>"
   ```
3. Record `<WORKSPACE_DIR>`, `<TMP_DIR>`, `<PLAN_PATH>`, and `<REVIEWS_DIR>` from the JSON output. In `specs-feature` mode `<TMP_DIR>` lives under `.specify/refines-tmp/<slug>/` (gitignored, disposable); in `specify-hidden` mode `<TMP_DIR>` equals `<WORKSPACE_DIR>`.

---

## State 3: Drafting the Refinement Plan (Plan-Artifact-Only)

**STRICT RULE: Only `<PLAN_PATH>` may be edited during States 3 and 4. Do NOT run test or build commands in this state (`core/review-principles.md` §7).**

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
   python3 "<EXT_ROOT>/scripts/guardrails.py" check-plan-only      --repo-root "."      --workspace "<WORKSPACE_DIR>"      --tmp-dir "<TMP_DIR>"
   ```
   If `"ok": false`, revert any unauthorized file modifications immediately before proceeding.

---

## State 4: Plan Review Loop (Stage-Specific `plan-*` Reviewers)

Skip the review loop if `effective_max_plan_review == 0` (still run `after_refine_plan` hook before State 5).

1. Select **plan-stage** reviewer roles based on `profile`, then apply the **UX trigger**:
   - Base roles:
     - `quick` or `standard`: `["plan-unified"]` -> `roles/plan-unified.md`
     - `careful`: `["plan-architect", "plan-qa", "plan-ssot"]` -> `roles/plan-architect.md`, `roles/plan-qa.md`, `roles/plan-ssot.md`
   - **UX trigger (all profiles with an active review stage):** append `plan-ux` (`roles/plan-ux.md`) when `ux_review == always`, OR when `ux_review == auto` AND (the plan touches files matching any `ux_paths` glob OR the task description / Section 2 concerns UI, copy, error messages, translations, or CLI output). Resulting rosters:
     - `quick`/`standard` with UX: `["plan-unified", "plan-ux"]`
     - `careful` with UX: `["plan-architect", "plan-qa", "plan-ssot", "plan-ux"]` (4 roles)
2. Set `iter = 1`. While `iter <= effective_max_plan_review`:
   a. Bump iteration counter in frontmatter:
      ```bash
      python3 "<EXT_ROOT>/scripts/workspace.py" set-status         --plan "<PLAN_PATH>" --status "plan_review" --bump-plan-iter
      ```
   b. Run selected `plan-*` reviewer(s) for `STAGE: plan`, `ITERATION: <iter>`:
      - Respect `subagents`:
        - `serial`: when the runtime supports subagents, this means **sequential invocations of isolated subagents** (one reviewer per subagent, one after another). Fall back to a sequential persona pass (same agent reading each role file in turn) ONLY when no subagent support exists.
        - `parallel`: if the runtime supports concurrent subagents, invoke all selected reviewers in parallel; otherwise fall back to serial execution and note it.
      - Each reviewer reads `core/review-contract.md`, `core/review-principles.md`, its `roles/<role>.md` file, `<PLAN_PATH>`, target SSOT files, and relevant code files (strictly read-only).
      - Pass each reviewer `STRICTNESS: <review_strictness>`, and for `iter >= 2` also `PREVIOUS_REVIEW: <REVIEWS_DIR>/plan-iter-<iter-1>-<role>.md` (delta mode per `core/review-contract.md` rule 6).
      - Save each reviewer's output to `<REVIEWS_DIR>/plan-iter-<iter>-<role>.md`, then validate it immediately:
        ```bash
        python3 "<EXT_ROOT>/scripts/workspace.py" validate-review --file "<REVIEWS_DIR>/plan-iter-<iter>-<role>.md"
        ```
        If `"ok": false`, fix the review file's format (headers/sections) and re-validate before aggregating.
   c. Aggregate verdicts across all reviewers in this iteration, resolving conflicting `[BLOCKER]`s with the hierarchy in `core/review-principles.md` §9:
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
      - **Selective retry (iter >= 2):** in iteration 2 and later, re-run ONLY the roles that returned `CHANGES_REQUESTED` in `iter - 1`, plus any role whose review area was changed by the remediation. Invoke them with delta-mode instructions (`PREVIOUS_REVIEW` above); roles that were `APPROVED` and untouched are not re-run (their approval carries over, surfaced by `summarize-reviews` as `APPROVED (from iter K)`).
3. Run `hooks.after_refine_plan` if configured in `.specify/extensions.yml` (resolve via `resolve_config.py --resolve-hooks --event "after_refine_plan"`).

---

## State 5: Plan Gate (`only-plan` / Approval Gate)

1. Run `guardrails.py check-plan-only` one final time to guarantee zero code edits occurred before approval.
2. Present a concise summary of `<PLAN_PATH>` (scope, user constraints, target state, phases/tasks `[T-001..T-NNN]`, test command, SSOT/doc impact, and plan review outcome). **MANDATORY:** the summary MUST start with the clickable Markdown link `**Plan:** [plan.md](<PLAN_PATH>)` (POSIX path from `workspace.py init` output).
3. Run the deterministic plan review summary and paste its `markdown` block into the chat verbatim:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" summarize-reviews --reviews-dir "<REVIEWS_DIR>" --stage plan
   ```
4. Branch on configuration:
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
3. **Snapshot before the first file edit** (protects the user's pre-existing uncommitted changes):
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" snapshot --repo-root "." --tmp-dir "<TMP_DIR>" --files <files listed in plan Sections 3-6>
   ```
4. Execute **Section 7 (`Ordered Execution Tasks`)** of `<PLAN_PATH>` strictly phase-by-phase and task-by-task (`[T-001]`, `[T-002]`, ...) while honoring all User Constraints in Section 1:
   - Tasks marked `[P]` within the same phase may be executed together if independent; otherwise execute strictly in listed order.
   - Verify each **Phase Checkpoint** before advancing to the next phase.
   - **`[CODE]` tasks:** Apply each atomic edit reusing existing repo patterns without code duplication. Check off `- [x]` immediately after completion.
   - **`[TEST]` tasks:** Add/update focused tests, run the exact test command(s), and paste the concise raw test output (command, exit code, pass/fail summary) into `## Execution Log` under **Tests Run**. Check off `- [x]` only after tests pass.
   - **`[SPEC]` tasks:** Update `spec.md`, `plan.md`, and `tasks.md` in **present tense** as timeless system truth. Never add changelogs, revision history, or patch notes. Check off `- [x]` (or `- [-] ... SKIPPED: <reason>`).
   - **`[DOC]` tasks:** Update affected user docs or verify `- [-] ... SKIPPED: <reason>`.
   - Log any justified deviations under **Deviations from Plan** in `## Execution Log`.
5. Run mandatory deterministic checks:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" verify-checked --plan "<PLAN_PATH>"
   python3 "<EXT_ROOT>/scripts/guardrails.py" check-ssot --feature-dir "<FEATURE_DIR>"
   ```
   - Fix any unchecked items, duplicate task IDs, missing skip reasons, or SSOT violations before moving to State 7.

---

## State 7: Implementation Review Loop (Stage-Specific `code-*` Reviewers)

Skip this state if `effective_max_implementation_review == 0`.

1. Select **code-stage** reviewer roles based on `profile`, then apply the **UX trigger** (same rule as State 4, evaluated against the implementation diff and `ux_paths`):
   - Base roles:
     - `quick` or `standard`: `["code-unified"]` -> `roles/code-unified.md`
     - `careful`: `["code-architect", "code-qa", "code-ssot"]` -> `roles/code-architect.md`, `roles/code-qa.md`, `roles/code-ssot.md`
   - With UX triggered: `quick`/`standard` -> `["code-unified", "code-ux"]` (`roles/code-ux.md`); `careful` -> `["code-architect", "code-qa", "code-ssot", "code-ux"]` (4 roles).
2. Set `iter = 1`. While `iter <= effective_max_implementation_review`:
   a. Bump iteration counter:
      ```bash
      python3 "<EXT_ROOT>/scripts/workspace.py" set-status         --plan "<PLAN_PATH>" --status "impl_review" --bump-impl-iter
      ```
   b. Invoke selected `code-*` reviewer(s) for `STAGE: impl`, `ITERATION: <iter>` (respecting `subagents: serial | parallel`, with the same subagent semantics as State 4).
      - Each reviewer reads `core/review-contract.md`, `core/review-principles.md`, its `roles/<role>.md` file, `<PLAN_PATH>`, `git diff`, `<FEATURE_DIR>/*.md`, and `Execution Log` (strictly read-only).
      - Save each output to `<REVIEWS_DIR>/impl-iter-<iter>-<role>.md`, then validate it:
        ```bash
        python3 "<EXT_ROOT>/scripts/workspace.py" validate-review --file "<REVIEWS_DIR>/impl-iter-<iter>-<role>.md"
        ```
      - Pass each reviewer `STRICTNESS: <review_strictness>`, and for `iter >= 2` also `PREVIOUS_REVIEW: <REVIEWS_DIR>/impl-iter-<iter-1>-<role>.md` (delta mode per `core/review-contract.md` rule 6).
   c. Aggregate verdicts (conflicting `[BLOCKER]`s resolved per `core/review-principles.md` §9):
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
      - **Selective retry (iter >= 2):** re-run ONLY the roles that returned `CHANGES_REQUESTED` in `iter - 1` plus roles whose review area changed with the remediation, in delta mode; untouched `APPROVED` roles carry over (shown as `APPROVED (from iter K)` by `summarize-reviews`).
3. On escalation or user abort during this state, offer to withdraw the implementation changes:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" rollback --repo-root "." --tmp-dir "<TMP_DIR>"
   ```
   (Restores pre-existing bytes and removes files created during State 6; it never runs `git checkout`, so the user's earlier uncommitted work survives.)

---

## State 8: Finalization, Hooks & Artifact Retention

1. Set plan status to `completed`:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" set-status      --plan "<PLAN_PATH>" --status "completed"
   ```
2. Run `hooks.after_refine_implement` if configured in `.specify/extensions.yml`.
3. Run the deterministic full summary and paste its `markdown` block into the final report:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" summarize-reviews --reviews-dir "<REVIEWS_DIR>" --stage all
   ```
4. Apply `artifacts_retention` (depends on `artifacts_location`):
   - `specs-feature` mode: ALWAYS remove `<TMP_DIR>` (`.specify/refines-tmp/<slug>/`, disposable) and **NEVER remove** the durable `<WORKSPACE_DIR>` under `specs/<feature>/refines/` — it survives regardless of `keep`/`cleanup`.
   - `specify-hidden` mode: remove `<WORKSPACE_DIR>` only when `artifacts_retention == cleanup`; otherwise (`keep`) leave it intact.
5. Output a concise final report listing:
   - The clickable link `**Plan:** [plan.md](<PLAN_PATH>)` at the top
   - Completed phases/tasks (`[T-001..T-NNN]`) and modified code, test, SSOT, and user documentation files
   - Test command executed and pass status
   - Review iterations completed (`plan-*` / `code-*`) and any non-blocking `[WARN]` notes
   - Workspace status (`kept at <WORKSPACE_DIR>` or `cleaned up`)
