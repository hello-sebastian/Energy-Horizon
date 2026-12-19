---
description: Generic refinement entry point (respects defaults.profile from refine.yml).
handoffs:
- label: Escalate to Full SpecKit Feature
  agent: speckit.specify
  prompt: The requested change exceeds leaf-level refinement scope. Create a full feature specification for it.
---


<!-- Extension: refine -->
<!-- Config: .specify/extensions/refine/ -->
## Entry Point: `speckit.refine` (Default Alias)

- **Default Profile:** `standard`
- **Raw Arguments:** `$ARGUMENTS`

Read and execute `.specify/extensions/refine/core/engine.md` from this extension root, passing:
- `<DEFAULT_PROFILE>` = `standard`
- `<RAW_ARGUMENTS>` = `$ARGUMENTS`
- `<PROFILE_EXPLICIT>` = `false` — do NOT pass `--profile-explicit` to `.specify/extensions/refine/scripts/resolve_config.py`, so `defaults.profile` from `refine.yml` (user or project) is respected; only an explicit `--profile <name>` in `$ARGUMENTS` overrides it.

Do not skip State 0 (`.specify/extensions/refine/scripts/resolve_config.py`) or any deterministic guardrail script.