# SpecKit Refine

[![GitHub](https://img.shields.io/badge/GitHub-Speckit-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/hello-sebastian/speckit-refine-extension)&ensp;![Community extension](https://img.shields.io/badge/Community%20extension-Custom-orange?style=for-the-badge)&ensp;![Version](https://img.shields.io/badge/Version-0.4.0--beta-informational?style=for-the-badge)&ensp;[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](LICENSE)&ensp;[![Star this Extension](https://img.shields.io/github/stars/hello-sebastian/speckit-refine-extension?style=for-the-badge&label=%E2%98%85%20Star%20this%20Extension&color=gold)](https://github.com/hello-sebastian/speckit-refine-extension)

**The fast lane for small changes in Spec Kit — ship the fix, keep `spec.md` true.**

SpecKit Refine is an extension for [Spec Kit](https://github.com/github/spec-kit) — not a replacement, not a separate framework. It plugs into your existing Spec Kit setup and covers the one thing Spec Kit doesn't: **changes to features that are already implemented**. Bug fixes, validation tweaks, copy and UI polish ship with one command, while your Single Source of Truth stays in sync — surgically patched, never rewritten.

**Works out of the box with every agent Spec Kit runs on:**
Claude Code · GitHub Copilot · Cursor · Windsurf · Gemini CLI · Codex · any other Spec Kit integration

## Sound familiar?

You need a small fix. The full Spec Kit pipeline (`/speckit-specify → /speckit-plan → /speckit-tasks → /speckit-implement`) is a cannon for a sparrow, so you just prompt the agent — quick vibe-fix, straight into the code. It works. Until it doesn't: five vibe-fixes later, `spec.md` describes a system that no longer exists, context has drifted, and the next big feature is built on a lie — or worse, the agent overwrites working code because it trusts stale docs.

**SpecKit Refine closes that gap.** Small changes get the same rigor as big ones, minus the ceremony:

- **One command.** No new feature directory, no four-command pipeline.
- **A `spec.md` that stays true.** Surgical, present-tense updates to the exact affected lines — never a rewrite, never changelog entries.
- **Your words as the contract.** Constraints like *"do not change button color"* are captured verbatim and enforced through execution and review.
- **A scope gate with teeth.** If a "small fix" turns out to touch architecture, public contracts, or schemas, the engine stops before editing anything and escalates to `/speckit-specify`.
- **Safe and reversible.** A git baseline is snapshotted before anything is touched, nothing outside the temporary plan workspace changes until you approve, and temp artifacts stay gitignored (or auto-deleted with one flag).

## See it in 10 seconds

```text
/speckit-refine-standard Bump the API client default timeout from 5s to 15s and retry once on 503
```

In one run, you get two diffs — code and spec, in sync:

```diff
  src/api_client.py
- DEFAULT_TIMEOUT = 5.0
+ DEFAULT_TIMEOUT = 15.0
+ RETRY_STATUSES = {503}

  def request(url: str) -> Response:
      resp = http.get(url, timeout=DEFAULT_TIMEOUT)
+     if resp.status_code in RETRY_STATUSES:
+         resp = http.get(url, timeout=DEFAULT_TIMEOUT)
      return resp

  specs/003-payments-client/spec.md     (surgical patch — the rest is untouched)
- The client SHALL time out after 5 seconds.
+ The client SHALL time out after 15 seconds.
+ The client SHALL retry a failed request once when the server returns 503.
```

The spec edit touches exactly two lines. No rewrite, no changelog section, no new files under `specs/`. A dedicated reviewer verifies code↔spec agreement before the run completes.

## The three paths for a small fix

Same request — *"add 429 retry handling to the payments client"* — three ways to do it:

| | Quick prompt (*vibe-fix*) | Full Spec Kit cycle | **Spec Kit + Refine** |
| --- | --- | --- | --- |
| **What it costs you** | one chat message | 4 commands + a new feature directory | 1 command + 1 approval |
| **`spec.md` after the fix** | stale — drift accumulates silently | accurate, but overkill for a leaf fix | accurate — surgical, present-tense patch |
| **Risk on the next feature** | high — the agent trusts stale docs | low | low — code and spec verified in sync |
| **Your constraints** | often forgotten by turn 3 | buried in ceremony | captured verbatim, enforced in execution + review |
| **Repo footprint** | none | a full feature directory | one gitignored temp plan (optional auto-cleanup) |

## Quickstart

**Requirements:** a Spec Kit project (`.specify/`, Spec Kit ≥ 0.1.0) · Python ≥ 3.11 (stdlib only — zero external packages) · Git (optional, strongly recommended for isolation checks)

### Option A — Terminal

**Install the latest release** (one command, no clone):

```bash
specify extension add --from https://github.com/hello-sebastian/speckit-refine-extension/releases/download/v0.4.0-beta/refine-v0.4.0-beta.zip
specify extension list   # verify: refine (v0.4.0-beta)
```

**Or install from source** — clone outside your project directory so you don't create a nested Git repo, then register the extension:

```bash
# 1. Clone outside your project
git clone https://github.com/hello-sebastian/speckit-refine-extension.git ~/speckit-refine-extension

# 2. Inside your Spec Kit project, register the extension
specify extension add --dev ~/speckit-refine-extension
specify extension list   # verify: refine (v0.4.0-beta)
```

Then open your agent and run your first refinement:

```text
/speckit-refine-standard Trim leading and trailing whitespace in the login email input, do not change button color
```

### Option B — Paste it to your agent

```text
Install the SpecKit Refine extension for this repo: clone
https://github.com/hello-sebastian/speckit-refine-extension into ~/speckit-refine-extension
(outside this project directory) and run `specify extension add --dev ~/speckit-refine-extension`.
Then run `/speckit-refine-standard` for this task: [describe your small fix].
This is a leaf-level refinement of an already-implemented feature — do not run `/speckit-specify`.
```

<details>
<summary>No Spec Kit extension CLI? Install manually</summary>

Clone directly into your project's extensions directory (extension id: `refine`):

```bash
git clone https://github.com/hello-sebastian/speckit-refine-extension.git .specify/extensions/refine
```

</details>

### The whole loop, 3 steps

1. **Describe the fix** — `/speckit-refine-standard <what + any constraints>`
2. **Approve the plan** — the agent drafts an impact manifest + ordered tasks and waits for your go-ahead (or skip the gate with `--auto-approve`)
3. **Watch it land** — code → tests → surgical `spec.md` patch → reviewer verdicts → final report

> **For AI agents reading this README:** every command, flag, config path, and file layout below is exact — don't improvise. Orchestration logic lives in `core/engine.md`; deterministic checks live in `scripts/`.

## What lands in your repo

```text
specs/<feature>/
├── spec.md · plan.md · tasks.md         # your SSOT — surgical edits only
└── refines/                             # durable refinement artifacts (default location)
    └── 20261218-api-timeout/
        ├── plan.md                      # impact manifests + ordered [T-NNN] tasks
        └── reviews/                     # reviewer verdicts (audit trail)
            ├── plan-iter-1-plan-unified.md
            └── impl-iter-1-code-unified.md

.specify/
├── refine.yml                           # optional defaults — copy from the bundled example
└── refines-tmp/                         # auto-gitignored, disposable run state
    └── 20261218-api-timeout/
        ├── baseline.json                # pre-edit git dirty snapshot
        └── rollback/                    # snapshot for safe undo (never `git checkout`)
```

- **Artifacts next to the feature (default).** Refine workspaces live in `specs/<feature>/refines/<date>-<slug>/`, so the plan and review trail ship with the feature. Prefer zero visible additions? Use `--artifacts-location specify-hidden` to move everything under `.specify/refines/` instead. Your feature's `spec.md`, `plan.md`, and `tasks.md` only ever receive surgical, present-tense edits.
- **Unique, collision-free names.** Every run gets `<YYYYMMDD>-<slug>`; if the name (or a `-<slug>` suffix) already exists anywhere in the repo, `-2`, `-3`, … are appended automatically.
- **Nothing is touched before approval.** A guard compares the working tree against `baseline.json` and proves only the refine workspace and `.specify/refines-tmp/` changed during planning and review.
- **Safe to interrupt, safe to undo.** Before the first code edit, a byte-level snapshot of the touched files is stored in `.specify/refines-tmp/`; `rollback` restores your pre-existing state — including uncommitted changes — and never runs `git checkout`.
- **Zero permanent clutter.** `.specify/refines-tmp/` is auto-added to `.gitignore` and deleted at the end of the run. The durable workspace under `specs/<feature>/refines/` is kept by default; `--artifacts-cleanup` removes it (hidden location only — the visible `specs/` workspace is never auto-deleted).

## When to use Refine — and when not to

| Your change | Reach for |
| --- | --- |
| Bugfix, validation tweak, copy/UI polish, edge case, small local refactor of an implemented feature | `/speckit-refine-standard` |
| New feature or module, public API / DB schema change, anything touching backward compatibility or security boundaries | Full Spec Kit (`/speckit-specify → /speckit-plan → /speckit-tasks → /speckit-implement`) |
| Throwaway script, prototype you'll delete | Neither — just prompt |

**Rule of thumb:** if you can describe the fix in one sentence about existing behavior, it's a refinement. If it deserves its own spec directory, it's a feature. And if you're hacking a 50-line script you'll never ship — just prompt, no tool needed.

**Not sure? Run `/speckit-refine-standard` anyway.** Discovery is strictly read-only; if the change is too big, the scope gate stops everything and hands you back to `/speckit-specify` before a single file is edited.

## Cheat sheet

### Commands

All refinement commands share one orchestration engine (`core/engine.md`) and stage-specific reviewers (`plan-*` before coding, `code-*` after).

| Command | Plan review | Code review | Best for |
| --- | --- | --- | --- |
| `/speckit-refine` | per `defaults.profile` from `refine.yml` (default: `standard`) | per profile | The entry point when you set a project/user default profile |
| `/speckit-refine-standard` | 1 × `plan-unified` (≤ 2 iters) | 1 × `code-unified` (≤ 2 iters) | Everyday fixes — the default |
| `/speckit-refine-quick` | skipped | 1 × `code-unified` (≤ 1 iter) | Copy tweaks, styling, trivial edge cases |
| `/speckit-refine-careful` | `plan-architect` + `plan-qa` + `plan-ssot` (≤ 4 iters) | `code-architect` + `code-qa` + `code-ssot` (≤ 4 iters) | Sensitive flows, complex validation, high-assurance polish |
| `/speckit-refine-config` | — | — | Inspect and change `refine.yml` right from chat (interactive or `set key=value`) |
| `/speckit-refine-resume` | — | — | Resume an interrupted refinement from its `plan.md` state |

> **Naming note:** Spec Kit clients map dots to hyphens in slash-command names (`speckit.refine.standard` → `/speckit-refine-standard`), so `speckit.refine` appears as `/speckit-refine`. The generic command is registered under the canonical name `speckit.refine.default` with `speckit.refine` as its alias — the Spec Kit CLI requires three-segment command names and would otherwise auto-correct a bare `speckit.refine` to `speckit.refine.refine`.

### Examples

```text
# Everyday refinement with an explicit user constraint
/speckit-refine-standard Adjust submit button padding to 12px, do not change button color

# Plan only — inspect the impact before any code is touched
/speckit-refine-standard --only-plan Align empty-state padding on the billing table

# Careful profile with parallel stage-specific specialists (plan-* then code-*)
/speckit-refine-careful --subagents-parallel Fix race condition in search input debounce

# Fast autonomous polish
/speckit-refine-quick --auto-approve Change submit button label from "Send" to "Save"
```

<details>
<summary><strong>All inline flags</strong></summary>

Every flag requires the `--` prefix. Bare words in the command (e.g. `quick`, `serial`, `profile=guest`) are **never** treated as flags — they are part of your task description and preserved verbatim.

| Flag | What it does |
| --- | --- |
| `--quick` / `--standard` / `--careful` / `--profile <name>` | Switch active profile (also `--profile:<name>`, `--profile=<name>`) |
| `--slug <name>` | Override the auto-generated workspace slug (kebab-case, repo-unique) |
| `--strictness <level>` | Review severity calibration: `pragmatic` \| `balanced` \| `strict` |
| `--ux-review <mode>` | Conditional UX reviewer: `auto` \| `always` \| `never` |
| `--artifacts-location <loc>` | Where durable artifacts land: `specs-feature` \| `specify-hidden` |
| `--only-plan` | Stop after drafting, reviewing, and summarizing the plan (zero code edits) |
| `--auto-approve` | Skip the manual approval gate when `IN_SCOPE` and plan review passes |
| `--no-reviews` | Disable both plan and implementation review loops |
| `--plan-review-only` | Run plan review loop; skip implementation review |
| `--implementation-review-only` | Skip plan review; run implementation review |
| `--max-review <N>` | Override max review iterations for both stages |
| `--max-plan-review <N>` | Override max iterations for plan review only |
| `--max-implementation-review <N>` | Override max iterations for implementation review only |
| `--subagents-serial` / `--subagents-parallel` | Run specialist reviewers sequentially (safer for local LLMs) or concurrently |
| `--artifacts-keep` / `--artifacts-cleanup` | Keep (gitignored) or delete the temp workspace on completion |

</details>

<details>
<summary><strong>Configuration hierarchy, YAML & lifecycle hooks</strong></summary>

Settings resolve deterministically (`scripts/resolve_config.py`), lowest to highest precedence:

1. Built-in profile defaults (`quick`, `standard`, `careful`)
2. User global config — `~/.specify/refine.yml`
3. Project config — `.specify/refine.yml`
4. Inline flags in the command arguments

Create the project config by copying the bundled example:

```bash
cp .specify/extensions/refine/templates/refine.yml.example .specify/refine.yml
```

```yaml
defaults:
  # profile: standard             # only meaningful for the generic /speckit-refine entry;
                                  # quick/standard/careful commands always win over this
  auto_approve: false             # skip the human gate when plan review passes
  reviews: both                   # both | none | plan-only | implementation-only
  max_review: 2                   # fallback iteration cap for both review stages
  subagents: serial               # serial is safer for local LLMs
  artifacts_retention: keep       # keep | cleanup
  artifacts_location: specs-feature  # specs-feature | specify-hidden
  review_strictness: balanced     # pragmatic | balanced | strict
  ux_review: auto                 # auto | always | never
```

Full config reference (including `only_plan`, `ux_paths`, `max_plan_review`, and `max_implementation_review`): [`templates/refine.yml.example`](templates/refine.yml.example). You can also inspect and edit the effective config from chat: `/speckit-refine-config`.

Every word in the command that is not a `--flag` — including constraints and exclusions — is preserved verbatim and treated as a high-priority requirement.

**Lifecycle hooks:** Four optional hooks — `before_refine_plan`, `after_refine_plan`, `before_refine_implement`, `after_refine_implement` — can be wired per project in `.specify/extensions.yml` (e.g., auto-commit before implementation).

</details>

## Under the hood

<details>
<summary><strong>State machine (State 0 → State 8)</strong></summary>

```text
[State 0] resolve_config.py (4-layer config + flag validation + user constraints)
    |
[State 1] Read-Only Discovery & Scope Gate --(OUT_OF_SCOPE)--> Escalate to /speckit-specify
    | (IN_SCOPE)
[State 2] Hook: before_refine_plan + workspace.py init (git baseline, unique slug, gitignore)
    |
[State 3] Draft 7-Section Plan (Impact Manifest + Section 7 Phased Ordered Tasks [T-NNN])
    |     + guardrails.py check-plan-only (plan-stage test execution is forbidden)
    v
[State 4] Plan Review Loop (plan-unified OR plan-architect / plan-qa / plan-ssot [+ plan-ux when triggered])
    |     |-- calibrated by --strictness; iter 2+ reviews delta against the previous round
    |     |-- ESCALATE_TO_FULL_SDD --> STOP & Escalate
    |     |-- Stagnation / Max Iter --> Human Decision Gate
    |     +-- APPROVED + Hook: after_refine_plan
    v
[State 5] Plan Gate (--only-plan | --auto-approve | Wait for User Approval)
    |     presents [plan.md](<PLAN_PATH>) link + deterministic review summary
    v
[State 6] Hook: before_refine_implement + workspace.py snapshot (byte-level, never `git checkout`)
    |     Execute Section 7 Phased Tasks [T-001..T-NNN] ([CODE], [TEST], [SPEC], [DOC])
    |     + workspace.py verify-checked (checkboxes, SKIPPED reasons, unique [T-NNN] IDs)
    |     + guardrails.py check-ssot (only lines added since HEAD)
    v
[State 7] Implementation Review Loop (code-unified OR code-architect / code-qa / code-ssot [+ code-ux when triggered])
    |     |-- ESCALATE_TO_FULL_SDD --> STOP & Escalate
    |     |-- Stagnation / Max Iter --> Human Decision Gate
    |     |-- escalation/abort offers workspace.py rollback (restores pre-existing bytes)
    |     +-- APPROVED
    v
[State 8] Finalize, Hook: after_refine_implement, review summary,
          retention: specs/ workspace kept by default (cleanup only hides .specify)
```

</details>

<details>
<summary><strong>Deterministic guardrails (4 Python stdlib scripts)</strong></summary>

1. **Pre-flight flag validation** (`scripts/resolve_config.py`) — rejects conflicting flags and invalid numbers before execution starts, while preserving your custom wording.
2. **Plan-artifact-only isolation** (`scripts/guardrails.py check-plan-only`) — compares against `baseline.json`; anything outside the refine workspace and `.specify/refines-tmp/` touched before approval is a hard failure.
3. **Task & checklist integrity** (`scripts/workspace.py verify-checked`) — fails on unchecked tasks, missing `SKIPPED: <reason>`, duplicate `[T-NNN]` IDs, or an empty checklist.
4. **SSOT purity & stagnation detection** (`scripts/guardrails.py check-ssot`, `scripts/workspace.py check-stagnation`) — scans only lines added since `HEAD` for changelog/patch-note phrasing in SSOT docs, and halts review loops when the same `[BLOCKER]` repeats across two consecutive iterations (then asks you what to do).
5. **Safe interruption & rollback** (`scripts/workspace.py snapshot` / `rollback`) — byte-level snapshot of the files about to be edited, restored on demand without `git checkout`, so uncommitted work always survives.

</details>

<details>
<summary><strong>7-section plan structure & 10 stage-specific reviewer roles</strong></summary>

Each refine plan in `specs/<feature>/refines/<date>-<slug>/plan.md` (or `.specify/refines/…` with `--artifacts-location specify-hidden`) separates **impact visibility** from **execution tracking**:

1. **Scope Check & User Constraints** — `IN_SCOPE` verdict + your explicit constraints/exclusions
2. **Diagnosis, Target State, Context & Research** — verified root cause, testable target state, exact touch-points, repo patterns to reuse
3. **Code Impact Manifest** — files touched and why (no checkboxes)
4. **Test Impact Manifest** — test files + exact runnable test command (no checkboxes)
5. **SpecKit SSOT Impact Manifest** — present-tense updates to `spec.md` / `plan.md` / `tasks.md` (no checkboxes)
6. **User Documentation Impact Manifest** — affected `README.md`/`docs/`, or `Unaffected: <reason>`
7. **Ordered Execution Tasks** — the single source of truth for checkboxes: phased with checkpoints, unique `[T-NNN]` IDs, optional `[P]` parallel markers, `[CODE]`/`[TEST]`/`[SPEC]`/`[DOC]` tags

**Two stages, ten roles:**
- **`plan-*` roles** (`roles/plan-*.md`) audit before any code exists: root-cause rigor, unambiguous target state, atomic single-purpose tasks (no "task bags"), dependency phases, executable test strategy, SSOT readiness.
- **`code-*` roles** (`roles/code-*.md`) audit after implementation: 1:1 `[T-NNN]` task fidelity, design and DRY checks, defect scanning (typo to structural), raw test proof in the Execution Log, and zero code-to-spec drift.
- `quick` and `standard` run the `unified` rubric; `careful` runs all three specialists per stage. All roles share one rulebook: `core/review-principles.md` + `core/review-contract.md`.
- **Security competence (conditional):** the architect/unified reviewers also check obvious security boundaries (input validation, secrets, injection surfaces) whenever the change touches auth, parsing, I/O, or external data.
- **UX reviewer (conditional):** `plan-ux` / `code-ux` join a stage automatically when the change touches your `ux_paths` (or UI/copy/error-message concerns in the task) with `--ux-review auto`, or on every run with `--ux-review always`.
- **Severity is calibrated** by `review_strictness` (`pragmatic` | `balanced` | `strict`), and reviewers only block on real defects — style nits are `[WARN]`s.
</details>

## Contributing & Development

You don't need to rewrite the engine to make this better. Easy ways in:

- Report a real case where the scope gate said yes when it should have said no (or vice versa) — edge cases make the gate smarter
- Sharpen a reviewer rubric in `roles/plan-*.md`, `roles/code-*.md`, or `core/review-principles.md`
- Improve drift-detection heuristics in `scripts/guardrails.py`
- Share an integration tip or `.specify/refine.yml` preset for your agent/local LLM setup

Run the test suite before opening a PR:

```bash
python3 -m unittest discover -s tests -v
```

If Refine ever saves you from a spec-drift firefight, star the repo ⭐.

## License

MIT © Sebastian Sikora. Built for [Spec Kit](https://github.com/github/spec-kit) — current release: [v0.4.0-beta](CHANGELOG.md).