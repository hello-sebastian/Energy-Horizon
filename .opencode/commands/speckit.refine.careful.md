---
description: High-rigor post-implementation refinement with dedicated Architect, QA, and SSOT reviewers.
handoffs:
- label: Escalate to Full SpecKit Feature
  agent: speckit.specify
  prompt: The requested change exceeds leaf-level refinement scope. Create a full feature specification for it.
---


<!-- Extension: refine -->
<!-- Config: .specify/extensions/refine/ -->
## Entry Point: `speckit.refine.careful` (Profile: `careful`)

- **Default Profile:** `careful`
- **Raw Arguments:** `$ARGUMENTS`

Read and execute `.specify/extensions/refine/core/engine.md` from this extension root, passing:
- `<DEFAULT_PROFILE>` = `careful`
- `<RAW_ARGUMENTS>` = `$ARGUMENTS`

Do not skip State 0 (`.specify/extensions/refine/scripts/resolve_config.py`) or any deterministic guardrail script.