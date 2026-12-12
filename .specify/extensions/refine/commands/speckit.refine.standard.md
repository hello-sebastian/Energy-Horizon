---
description: Balanced post-implementation refinement with separate plan and implementation review passes.
handoffs:
  - label: Escalate to Full SpecKit Feature
    agent: speckit.specify
    prompt: The requested change exceeds leaf-level refinement scope. Create a full feature specification for it.
---

## Entry Point: `speckit.refine.standard` (Profile: `standard`)

- **Default Profile:** `standard`
- **Raw Arguments:** `$ARGUMENTS`

Read and execute `core/engine.md` from this extension root, passing:
- `<DEFAULT_PROFILE>` = `standard`
- `<RAW_ARGUMENTS>` = `$ARGUMENTS`

Do not skip State 0 (`scripts/resolve_config.py`) or any deterministic guardrail script.
