#!/usr/bin/env python3
"""Deterministic configuration and CLI argument resolver for speckit.refine."""

from __future__ import annotations

import argparse
import copy
import json
import re
import shlex
import sys
from pathlib import Path
from typing import Any

BUILTIN_PROFILES: dict[str, dict[str, Any]] = {
    "quick": {
        "reviews": "implementation-only",
        "max_plan_review": 0,
        "max_implementation_review": 1,
    },
    "standard": {
        "reviews": "both",
        "max_plan_review": 2,
        "max_implementation_review": 2,
    },
    "careful": {
        "reviews": "both",
        "max_plan_review": 4,
        "max_implementation_review": 4,
    },
}

BUILTIN_DEFAULTS: dict[str, Any] = {
    "profile": "standard",
    "only_plan": False,
    "auto_approve": False,
    "reviews": "both",
    "max_review": 2,
    "max_plan_review": None,
    "max_implementation_review": None,
    "subagents": "serial",
    "artifacts_retention": "keep",
}

VALID_PROFILES = {"quick", "standard", "careful"}
VALID_REVIEWS = {"both", "none", "plan-only", "implementation-only"}
VALID_SUBAGENTS = {"serial", "parallel"}
VALID_RETENTION = {"keep", "cleanup"}


def _parse_scalar(raw: str) -> Any:
    val = raw.strip()
    if not val or val.lower() in {"null", "~", "none"}:
        return None
    if val.lower() == "true":
        return True
    if val.lower() == "false":
        return False
    if (val.startswith('"') and val.endswith('"')) or (val.startswith("'") and val.endswith("'")):
        return val[1:-1]
    if re.fullmatch(r"-?\d+", val):
        return int(val)
    return val


def load_simple_yaml(path: Path) -> dict[str, Any]:
    """Minimal indentation-based YAML parser (stdlib-only) for refine.yml."""
    if not path.exists():
        return {}

    root: dict[str, Any] = {}
    stack: list[tuple[int, dict[str, Any]]] = [(-1, root)]

    for line_no, raw_line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        cleaned = re.sub(r'\s+#(?=(?:[^"]*"[^"]*")*[^"]*$).*$', "", raw_line).rstrip()
        if not cleaned.strip():
            continue

        indent = len(cleaned) - len(cleaned.lstrip(" "))
        content = cleaned.strip()

        if ":" not in content:
            raise ValueError(f"Invalid YAML syntax in {path}:{line_no}: {raw_line}")

        key, _, rest = content.partition(":")
        key = key.strip()
        rest = rest.strip()

        while len(stack) > 1 and indent <= stack[-1][0]:
            stack.pop()

        current = stack[-1][1]
        if rest == "":
            child: dict[str, Any] = {}
            current[key] = child
            stack.append((indent, child))
        else:
            current[key] = _parse_scalar(rest)

    return root


def _normalize_flag_token(token: str) -> str:
    return token.lstrip("-").lower()


def parse_arguments(raw_args: str) -> tuple[dict[str, Any], str]:
    """Extract known refine flags from $ARGUMENTS and return (overrides, remaining_task_text)."""
    if not raw_args.strip():
        return {}, ""

    try:
        tokens = shlex.split(raw_args)
    except ValueError:
        tokens = raw_args.split()

    overrides: dict[str, Any] = {}
    remaining: list[str] = []
    seen_review_modes: set[str] = set()
    seen_subagent_modes: set[str] = set()

    i = 0
    while i < len(tokens):
        tok = tokens[i]
        norm = _normalize_flag_token(tok)

        if norm in VALID_PROFILES:
            overrides["profile"] = norm
            i += 1
            continue
        if norm.startswith("profile:") or norm.startswith("profile="):
            val = re.split(r"[:=]", norm, maxsplit=1)[1]
            if not val and i + 1 < len(tokens):
                i += 1
                val = tokens[i].lower()
            if val not in VALID_PROFILES:
                raise ValueError(f"Unknown profile '{val}'. Expected one of: {sorted(VALID_PROFILES)}")
            overrides["profile"] = val
            i += 1
            continue

        if norm in {"only-plan", "only_plan"}:
            overrides["only_plan"] = True
            i += 1
            continue
        if norm in {"auto-approve", "auto_approve"}:
            overrides["auto_approve"] = True
            i += 1
            continue

        if norm in {"no-reviews", "no_reviews"}:
            seen_review_modes.add("none")
            overrides["reviews"] = "none"
            i += 1
            continue
        if norm in {"plan-review-only", "plan_review_only"}:
            seen_review_modes.add("plan-only")
            overrides["reviews"] = "plan-only"
            i += 1
            continue
        if norm in {"implementation-review-only", "implementation_review_only", "impl-review-only"}:
            seen_review_modes.add("implementation-only")
            overrides["reviews"] = "implementation-only"
            i += 1
            continue

        if norm in {"subagents-parallel", "subagents-pararel", "subagents_parallel", "parallel"}:
            seen_subagent_modes.add("parallel")
            overrides["subagents"] = "parallel"
            i += 1
            continue
        if norm in {"subagents-serial", "subagents_serial", "serial"}:
            seen_subagent_modes.add("serial")
            overrides["subagents"] = "serial"
            i += 1
            continue
        if norm.startswith("subagents:") or norm.startswith("subagents="):
            val = re.split(r"[:=]", norm, maxsplit=1)[1]
            if not val and i + 1 < len(tokens):
                i += 1
                val = tokens[i].lower()
            if val == "pararel":
                val = "parallel"
            if val not in VALID_SUBAGENTS:
                raise ValueError(f"Invalid subagents mode '{val}'. Expected serial or parallel.")
            seen_subagent_modes.add(val)
            overrides["subagents"] = val
            i += 1
            continue

        if norm in {"artifacts-keep", "artifacts-cleanup"}:
            overrides["artifacts_retention"] = norm.split("-", 1)[1]
            i += 1
            continue

        m = re.match(
            r"^(max-review|max-plan-review|max-implementation-review|max-impl-review)(?:[:=](.*))?$",
            norm,
        )
        if m:
            raw_key, inline_val = m.group(1), m.group(2)
            key_map = {
                "max-review": "max_review",
                "max-plan-review": "max_plan_review",
                "max-implementation-review": "max_implementation_review",
                "max-impl-review": "max_implementation_review",
            }
            target_key = key_map[raw_key]
            val_str = inline_val if inline_val not in (None, "") else None
            if val_str is None:
                if i + 1 >= len(tokens):
                    raise ValueError(f"Flag '{tok}' requires a non-negative integer value.")
                i += 1
                val_str = tokens[i]
            if not re.fullmatch(r"\d+", val_str):
                raise ValueError(f"Flag '{tok}' expects a non-negative integer, got '{val_str}'.")
            overrides[target_key] = int(val_str)
            i += 1
            continue

        remaining.append(tok)
        i += 1

    if len(seen_review_modes) > 1:
        raise ValueError(
            f"Conflicting review flags specified: {sorted(seen_review_modes)}. Choose only one."
        )
    if len(seen_subagent_modes) > 1:
        raise ValueError(
            "Conflicting subagent execution flags: cannot specify both serial and parallel."
        )

    return overrides, " ".join(remaining).strip()


def _apply_layer(state: dict[str, Any], layer: dict[str, Any], active_profile: str) -> None:
    defaults = layer.get("defaults", {})
    if isinstance(defaults, dict):
        for k, v in defaults.items():
            if k in state and v is not None:
                state[k] = v

    profiles = layer.get("profiles", {})
    if isinstance(profiles, dict) and isinstance(profiles.get(active_profile), dict):
        for k, v in profiles[active_profile].items():
            if k in state and v is not None:
                state[k] = v


def resolve(
    default_profile: str,
    user_config_path: Path,
    project_config_path: Path,
    raw_args: str,
) -> dict[str, Any]:
    warnings: list[str] = []
    overrides, task_description = parse_arguments(raw_args)

    user_cfg = load_simple_yaml(user_config_path)
    project_cfg = load_simple_yaml(project_config_path)

    active_profile = default_profile
    for cfg in (user_cfg, project_cfg):
        prof = cfg.get("defaults", {}).get("profile") if isinstance(cfg.get("defaults"), dict) else None
        if prof:
            active_profile = str(prof)
    if "profile" in overrides:
        active_profile = overrides["profile"]

    if active_profile not in VALID_PROFILES:
        raise ValueError(f"Invalid profile '{active_profile}'. Expected one of: {sorted(VALID_PROFILES)}")

    state = copy.deepcopy(BUILTIN_DEFAULTS)
    state["profile"] = active_profile
    _apply_layer(state, {"profiles": BUILTIN_PROFILES}, active_profile)
    _apply_layer(state, user_cfg, active_profile)
    _apply_layer(state, project_cfg, active_profile)

    explicit_plan_max = "max_plan_review" in overrides
    explicit_impl_max = "max_implementation_review" in overrides
    for k, v in overrides.items():
        state[k] = v

    if "max_review" in overrides:
        if not explicit_plan_max:
            state["max_plan_review"] = overrides["max_review"]
        if not explicit_impl_max:
            state["max_implementation_review"] = overrides["max_review"]

    if state["reviews"] not in VALID_REVIEWS:
        raise ValueError(f"Invalid reviews mode '{state['reviews']}'.")
    if state["subagents"] not in VALID_SUBAGENTS:
        raise ValueError(f"Invalid subagents mode '{state['subagents']}'.")
    if state["artifacts_retention"] not in VALID_RETENTION:
        raise ValueError(f"Invalid artifacts_retention '{state['artifacts_retention']}'.")

    base_max = int(state["max_review"])
    eff_plan = int(state["max_plan_review"]) if state["max_plan_review"] is not None else base_max
    eff_impl = (
        int(state["max_implementation_review"])
        if state["max_implementation_review"] is not None
        else base_max
    )

    reviews_mode = state["reviews"]
    if reviews_mode == "none":
        eff_plan = 0
        eff_impl = 0
    elif reviews_mode == "plan-only":
        eff_impl = 0
    elif reviews_mode == "implementation-only":
        eff_plan = 0

    if state["only_plan"] and eff_impl > 0:
        warnings.append(
            "only-plan is enabled: implementation and implementation-review stages will be skipped."
        )
        eff_impl = 0

    state["effective_max_plan_review"] = eff_plan
    state["effective_max_implementation_review"] = eff_impl

    summary_line = (
        f"Active: profile={state['profile']} | "
        f"reviews={reviews_mode} (plan:{eff_plan}, impl:{eff_impl}) | "
        f"subagents={state['subagents']} | "
        f"only_plan={str(state['only_plan']).lower()} | "
        f"auto_approve={str(state['auto_approve']).lower()}"
    )

    return {
        "ok": True,
        "config": state,
        "task_description": task_description,
        "warnings": warnings,
        "summary_line": summary_line,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Resolve speckit.refine configuration.")
    parser.add_argument("--default-profile", default="standard")
    parser.add_argument("--user-config", default=str(Path.home() / ".specify" / "refine.yml"))
    parser.add_argument("--project-config", default=".specify/refine.yml")
    parser.add_argument("--args", default="")
    args = parser.parse_args()

    try:
        result = resolve(
            default_profile=args.default_profile,
            user_config_path=Path(args.user_config),
            project_config_path=Path(args.project_config),
            raw_args=args.args,
        )
        print(json.dumps(result, indent=2))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2))
        return 2


if __name__ == "__main__":
    sys.exit(main())
