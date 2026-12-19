---
description: Resume an interrupted refinement from its plan.md state.
---


<!-- Extension: refine -->
<!-- Config: .specify/extensions/refine/ -->
## Entry Point: `speckit.refine.resume`

Resume a refinement that was interrupted (session ended, human decision pending, or stopped mid-implementation).

1. Determine the plan location:
   - If `$ARGUMENTS` contains a path, use it as `<PLAN_ARG>`.
   - Otherwise pass no `--plan` and let the script find the most recent plan.
2. Query the resume state:
   ```bash
   python3 "<EXT_ROOT>/scripts/workspace.py" resume-info --repo-root "." [--plan "<PLAN_ARG>"]
   ```
3. Report to the user:
   - The current `status` and the `next_state` to resume from (per the status → state mapping in the script output).
   - The clickable link `**Plan:** [plan.md](<PLAN_PATH>)` using the `plan_path` from the JSON output (POSIX path).
   - The count and IDs of remaining unchecked tasks (`unchecked_tasks`); already-checked `[x]` tasks are skipped.
   - If `status` is `completed` or `escalated`, say so plainly and STOP (nothing to resume; suggest starting a new refinement instead).
4. Read and execute `.specify/extensions/refine/core/engine.md` from this extension root, resuming **exactly at `next_state`** (do NOT re-run earlier states):
   - `<RAW_ARGUMENTS>` = any extra instructions in `$ARGUMENTS` (beyond a leading plan path), used only to refresh context — the plan file remains the source of truth.
   - Reconstruct working-memory config from the plan frontmatter (`profile`, `artifacts_location`, `review_strictness`, `ux_review`) and from `<TMP_DIR>`/`baseline.json` where needed; re-run State 0's resolver ONLY if the frontmatter lacks a field.
   - In State 6, skip every task already marked `[x]`; execute only unchecked (`[ ]`) tasks, and never re-snapshot files already covered by an existing `<TMP_DIR>/rollback-manifest.json` unless the user asks for a fresh snapshot.