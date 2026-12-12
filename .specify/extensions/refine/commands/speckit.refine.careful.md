---
description: High-rigor post-implementation refinement with dedicated Architect, QA, and SSOT reviewers.
handoffs:
  - label: Escalate to Full SpecKit Feature
    agent: speckit.specify
    prompt: The requested change exceeds leaf-level refinement scope. Create a full feature specification for it.
---

## Entry Point: `speckit.refine.careful` (Profile: `careful`)

- **Default Profile:** `careful`
- **Raw Arguments:** `$ARGUMENTS`

Read and execute `core/engine.md` from this extension root, passing:
- `<DEFAULT_PROFILE>` = `careful`
- `<RAW_ARGUMENTS>` = `$ARGUMENTS`

Do not skip State 0 (`scripts/resolve_config.py`) or any deterministic guardrail script.
