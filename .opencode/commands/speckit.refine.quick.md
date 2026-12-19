---
description: Fast post-implementation refinement (skips plan review, runs 1 implementation review).
handoffs:
- label: Escalate to Full SpecKit Feature
  agent: speckit.specify
  prompt: The requested change exceeds leaf-level refinement scope. Create a full feature specification for it.
---


<!-- Extension: refine -->
<!-- Config: .specify/extensions/refine/ -->
## Entry Point: `speckit.refine.quick` (Profile: `quick`)

- **Default Profile:** `quick`
- **Raw Arguments:** `$ARGUMENTS`

Read and execute `.specify/extensions/refine/core/engine.md` from this extension root, passing:
- `<DEFAULT_PROFILE>` = `quick`
- `<RAW_ARGUMENTS>` = `$ARGUMENTS`
- `<PROFILE_EXPLICIT>` = `true` — in State 0 pass `--profile-explicit` to `.specify/extensions/refine/scripts/resolve_config.py`, because this profile is an explicit user choice and `defaults.profile` from `refine.yml` must NOT override it.

Do not skip State 0 (`.specify/extensions/refine/scripts/resolve_config.py`) or any deterministic guardrail script.