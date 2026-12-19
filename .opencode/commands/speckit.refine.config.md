---
description: Inspect and change refine.yml configuration from chat (interactive or one-liner).
---


<!-- Extension: refine -->
<!-- Config: .specify/extensions/refine/ -->
## Entry Point: `speckit.refine.config`

Configure `speckit.refine` without leaving the chat. Let `<EXT_ROOT>` be this extension's root directory and `<TARGET>` be the config file chosen by scope: `.specify/refine.yml` (project, default) or `$HOME/.specify/refine.yml` (user, `--global`).

Two invocation modes:

### Mode 1 — One-liner: `set <key>=<value> [--global]`

If `$ARGUMENTS` matches `set <key>=<value>` (optionally ending with `--global`):

1. Run directly (this creates the file from the bundled template when it does not exist yet, preserves inline comments, and rejects list keys):
   ```bash
   python3 "<EXT_ROOT>/scripts/resolve_config.py" --set "<key>=<value>"      --scope <project|user> --template "<EXT_ROOT>/templates/refine.yml.example"
   ```
   Use `--scope user` when `--global` was given, otherwise `--scope project`.
2. Report the JSON result: confirm `old` -> `new` for the changed key and the target file path. If `"ok": false`, show `"error"` verbatim (e.g., the list-key rejection for `ux_paths` tells the user to edit the YAML block instead).

### Mode 2 — No arguments (interactive)

1. Show the current effective configuration:
   ```bash
   python3 "<EXT_ROOT>/scripts/resolve_config.py" --inspect --scope <project|user>
   ```
   Render a Markdown table with columns **Opcja | Wartość | Źródło | Dozwolone**, one row per config key, using `config` for the value, `sources` for the source (`built-in` / `user` / `project` / `cli`), and these allowed values:
   - `profile`: `quick | standard | careful`
   - `subagents`: `serial | parallel`
   - `reviews`: `plan | impl | both`
   - `artifacts_retention`: `keep | cleanup`
   - `artifacts_location`: `specs-feature | specify-hidden`
   - `review_strictness`: `pragmatic | balanced | strict`
   - `ux_review`: `auto | always | never`
   - `only_plan`, `auto_approve`: `true | false`
   - `max_review`, `max_plan_review`, `max_implementation_review`: integer `>= 0`
   - `ux_paths`: YAML list (edit the YAML block, not `--set`)

   Then print the current raw YAML block of `<TARGET>` (or note that the file does not exist yet and will be created from the template on first change).
2. End with exactly this one-line hint:
   `Napisz co zmienić, np. \`subagents=parallel\`, albo wklej zmodyfikowany YAML.`
3. **WAIT for the user's next message**, then route it:
   - **Single scalar change** (`<key>=<value>` or `set <key>=<value>`): run the Mode 1 command above with the chosen scope and confirm `old` -> `new`.
   - **Pasted YAML block:**
     1. Save it to a temporary file (e.g., `<TARGET>.candidate.yml`).
     2. Validate:
        ```bash
        python3 "<EXT_ROOT>/scripts/resolve_config.py" --validate-file "<TARGET>.candidate.yml"
        ```
     3. If `"ok": false`, show the `"error"` and DO NOT overwrite anything; ask for a corrected block.
     4. If `"ok": true`, show a short diff between the current `<TARGET>` and the candidate, then **only after validation passed** overwrite `<TARGET>` with the candidate and delete the temp file. Confirm the change.
   - Anything else: repeat the hint.

Never edit `.specify/refine.yml` by hand outside this validated flow; list keys (`ux_paths`) are only changed via the pasted-YAML path.