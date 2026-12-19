#!/usr/bin/env python3
"""Deterministic configuration and CLI argument resolver for speckit.refine."""

from __future__ import annotations

import argparse
import copy
import json
import re
import shlex
import shutil
import sys
from pathlib import Path
from typing import Any

BUILTIN_PROFILES: dict[str, dict[str, Any]] = {
    "quick": {
        "reviews": "implementation-only",
        "max_plan_review": 0,
        "max_implementation_review": 1,
        "review_strictness": "pragmatic",
    },
    "standard": {
        "reviews": "both",
        "max_plan_review": 2,
        "max_implementation_review": 2,
        "review_strictness": "balanced",
    },
    "careful": {
        "reviews": "both",
        "max_plan_review": 4,
        "max_implementation_review": 4,
        "review_strictness": "strict",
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
    "artifacts_location": "specs-feature",
    "review_strictness": "balanced",
    "ux_review": "auto",
    "ux_paths": [
        "*.tsx",
        "*.jsx",
        "*.vue",
        "*.svelte",
        "*.html",
        "*.css",
        "*.scss",
        "locales/**",
        "i18n/**",
    ],
}

VALID_PROFILES = {"quick", "standard", "careful"}
VALID_REVIEWS = {"both", "none", "plan-only", "implementation-only"}
VALID_SUBAGENTS = {"serial", "parallel"}
VALID_RETENTION = {"keep", "cleanup"}
VALID_ARTIFACTS_LOCATION = {"specs-feature", "specify-hidden"}
VALID_STRICTNESS = {"pragmatic", "balanced", "strict"}
VALID_UX_REVIEW = {"auto", "always", "never"}

# Keys whose value is a YAML list: --set must refuse them (edit the YAML block instead).
LIST_KEYS = {"ux_paths"}

# Keys accepted inside profiles.{quick,standard,careful} sections of refine.yml.
PROFILE_KEYS = {
    "reviews",
    "max_plan_review",
    "max_implementation_review",
    "review_strictness",
}

HOOK_EVENTS = {
    "before_refine_plan",
    "after_refine_plan",
    "before_refine_implement",
    "after_refine_implement",
}

# Stop words for auto-slug generation (English + Polish).
STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "for", "with", "without", "to", "of",
    "in", "on", "at", "by", "from", "is", "are", "was", "were", "be", "been",
    "this", "that", "these", "those", "it", "its", "as", "into", "about",
    "over", "after", "before", "when", "while", "if", "then", "than", "so",
    "such", "not", "no", "do", "does", "did", "can", "could", "should",
    "would", "will", "shall", "may", "might", "must", "have", "has", "had",
    "up", "down", "out", "off", "again", "more", "most", "other", "some",
    "only", "own", "same", "too", "very", "just", "fix", "update", "add",
    "i", "w", "z", "na", "do", "dla", "sie", "nie", "jak", "ale", "lub",
    "czy", "co", "tez", "juz", "bo", "gdy", "ze", "zeby", "po", "przed",
    "nad", "pod", "przy", "bez", "przez", "od", "tak", "tylko", "bardzo",
    "jesli", "chyba", "mimo", "oraz", "kazdy",
}

# Basic Polish diacritics transliteration for filesystem-safe slugs.
_PL_TRANSLIT = str.maketrans(
    {
        "ą": "a", "ć": "c", "ę": "e", "ł": "l", "ń": "n",
        "ó": "o", "ś": "s", "ź": "z", "ż": "z",
        "Ą": "a", "Ć": "c", "Ę": "e", "Ł": "l", "Ń": "n",
        "Ó": "o", "Ś": "s", "Ź": "z", "Ż": "z",
    }
)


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


def _strip_inline_comment(raw_line: str) -> str:
    return re.sub(r'\s+#(?=(?:[^"]*"[^"]*")*[^"]*$).*$', "", raw_line).rstrip()


def load_simple_yaml(path: Path) -> dict[str, Any]:
    """Minimal indentation-based YAML parser (stdlib-only) for refine.yml.

    Supports nested mappings, scalar lists (``- item``) and lists of
    mappings (``- command: x`` with aligned follow-up keys).
    """
    if not path.exists():
        return {}

    lines: list[tuple[int, int, str]] = []
    for line_no, raw_line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        cleaned = _strip_inline_comment(raw_line)
        stripped = cleaned.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(cleaned) - len(cleaned.lstrip(" "))
        lines.append((line_no, indent, stripped))

    if not lines:
        return {}

    value, next_i = _parse_block(lines, 0, lines[0][1], path)
    if next_i != len(lines):
        line_no, _, content = lines[next_i]
        raise ValueError(f"Invalid YAML syntax in {path}:{line_no}: {content}")
    if not isinstance(value, dict):
        raise ValueError(f"Invalid YAML syntax in {path}: expected a top-level mapping")
    return value


def _parse_block(
    lines: list[tuple[int, int, str]], i: int, indent: int, path: Path
) -> tuple[Any, int]:
    if i >= len(lines):
        return None, i
    if lines[i][2].startswith("- "):
        return _parse_list(lines, i, indent, path)
    return _parse_map(lines, i, indent, path)


def _parse_map(
    lines: list[tuple[int, int, str]], i: int, indent: int, path: Path
) -> tuple[dict[str, Any], int]:
    result: dict[str, Any] = {}
    while i < len(lines):
        line_no, ind, content = lines[i]
        if ind < indent:
            break
        if ind > indent or content.startswith("- ") or ":" not in content:
            raise ValueError(f"Invalid YAML syntax in {path}:{line_no}: {content}")
        key, _, rest = content.partition(":")
        key = key.strip()
        rest = rest.strip()
        i += 1
        if rest == "":
            if i < len(lines) and lines[i][1] > indent:
                value, i = _parse_block(lines, i, lines[i][1], path)
            elif (
                i < len(lines)
                and lines[i][1] == indent
                and lines[i][2].startswith("- ")
            ):
                value, i = _parse_list(lines, i, indent, path)
            else:
                value = None
        else:
            value = _parse_scalar(rest)
        result[key] = value
    return result, i


def _parse_list(
    lines: list[tuple[int, int, str]], i: int, indent: int, path: Path
) -> tuple[list[Any], int]:
    items: list[Any] = []
    while i < len(lines) and lines[i][1] == indent and lines[i][2].startswith("- "):
        line_no, _, content = lines[i]
        rest = content[2:].strip()
        i += 1
        if not rest:
            if i < len(lines) and lines[i][1] > indent:
                value, i = _parse_block(lines, i, lines[i][1], path)
            else:
                value = None
            items.append(value)
            continue
        if re.match(r"^[^\s:]+:(\s|$)", rest):
            # Inline mapping item ("- command: x") plus aligned follow-up keys.
            sub: list[tuple[int, int, str]] = [(line_no, indent + 2, rest)]
            while i < len(lines) and lines[i][1] > indent:
                sub.append(lines[i])
                i += 1
            item, _ = _parse_map(sub, 0, indent + 2, path)
            items.append(item)
        else:
            items.append(_parse_scalar(rest))
    return items, i


def _normalize_flag_token(token: str) -> str:
    return token.lstrip("-").lower()


def parse_arguments(raw_args: str) -> tuple[dict[str, Any], str]:
    """Extract known refine flags from $ARGUMENTS and return (overrides, remaining_task_text).

    Only tokens starting with '-' or '--' are treated as flags. Bare words
    (e.g. 'quick', 'serial', 'profile=guest', 'serial:true') always belong to
    the task description.
    """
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
        if not tok.startswith("-"):
            remaining.append(tok)
            i += 1
            continue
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
            r"^(slug|strictness|ux-review|artifacts-location)(?:[:=](.*))?$",
            norm,
        )
        if m:
            raw_key, inline_val = m.group(1), m.group(2)
            key_map = {
                "slug": "slug",
                "strictness": "review_strictness",
                "ux-review": "ux_review",
                "artifacts-location": "artifacts_location",
            }
            target_key = key_map[raw_key]
            val = inline_val if inline_val not in (None, "") else None
            if val is None:
                if i + 1 >= len(tokens):
                    raise ValueError(f"Flag '--{raw_key}' requires a value.")
                i += 1
                val = tokens[i]
            val = val.strip()
            if target_key == "review_strictness" and val not in VALID_STRICTNESS:
                raise ValueError(
                    f"Invalid review_strictness '{val}'. Expected one of: {sorted(VALID_STRICTNESS)}"
                )
            if target_key == "ux_review" and val not in VALID_UX_REVIEW:
                raise ValueError(
                    f"Invalid ux_review '{val}'. Expected one of: {sorted(VALID_UX_REVIEW)}"
                )
            if target_key == "artifacts_location" and val not in VALID_ARTIFACTS_LOCATION:
                raise ValueError(
                    f"Invalid artifacts_location '{val}'. Expected one of: {sorted(VALID_ARTIFACTS_LOCATION)}"
                )
            if target_key == "slug" and not val:
                raise ValueError("Flag '--slug' requires a non-empty value.")
            overrides[target_key] = val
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


def _auto_slug(task_description: str) -> str:
    """Deterministic slug: first <=5 meaningful words (EN+PL stop words dropped), kebab-case, <=40 chars."""
    words = re.findall(r"[0-9A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ]+", task_description)
    picked: list[str] = []
    for word in words:
        norm = word.translate(_PL_TRANSLIT).lower()
        if len(norm) < 2 or norm in STOPWORDS:
            continue
        picked.append(norm)
        if len(picked) == 5:
            break
    if not picked:
        return "refinement"
    slug = "-".join(picked)
    if len(slug) > 40:
        slug = slug[:40].rsplit("-", 1)[0]
    return slug or "refinement"


def _apply_layer(
    state: dict[str, Any],
    layer: dict[str, Any],
    active_profile: str,
    sources: dict[str, str],
    source_name: str,
) -> None:
    defaults = layer.get("defaults", {})
    if isinstance(defaults, dict):
        for k, v in defaults.items():
            if k in state and v is not None:
                state[k] = v
                sources[k] = source_name

    profiles = layer.get("profiles", {})
    if isinstance(profiles, dict) and isinstance(profiles.get(active_profile), dict):
        for k, v in profiles[active_profile].items():
            if k in state and v is not None:
                state[k] = v
                sources[k] = source_name


def _resolve_core(
    default_profile: str,
    user_config_path: Path,
    project_config_path: Path,
    raw_args: str,
    profile_explicit: bool = False,
) -> tuple[dict[str, Any], dict[str, str], list[str], str, dict[str, Any]]:
    warnings: list[str] = []
    overrides, task_description = parse_arguments(raw_args)

    user_cfg = load_simple_yaml(user_config_path)
    project_cfg = load_simple_yaml(project_config_path)

    active_profile = default_profile
    if not profile_explicit:
        # defaults.profile only steers the generic alias, never an explicit
        # quick/standard/careful invocation.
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
    sources: dict[str, str] = {k: "built-in" for k in BUILTIN_DEFAULTS}
    _apply_layer(state, {"profiles": BUILTIN_PROFILES}, active_profile, sources, "built-in")
    _apply_layer(state, user_cfg, active_profile, sources, "user")
    _apply_layer(state, project_cfg, active_profile, sources, "project")

    explicit_plan_max = "max_plan_review" in overrides
    explicit_impl_max = "max_implementation_review" in overrides
    for k, v in overrides.items():
        if k == "slug":
            continue  # slug never enters config; it is reported at top level
        state[k] = v
        sources[k] = "cli"

    if profile_explicit and "profile" not in overrides:
        # defaults.profile must not leak into state via the generic layer loop;
        # only an explicit --profile flag in $ARGUMENTS may change it here.
        state["profile"] = active_profile
        sources["profile"] = "built-in"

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
    if state["artifacts_location"] not in VALID_ARTIFACTS_LOCATION:
        raise ValueError(f"Invalid artifacts_location '{state['artifacts_location']}'.")
    if state["review_strictness"] not in VALID_STRICTNESS:
        raise ValueError(f"Invalid review_strictness '{state['review_strictness']}'.")
    if state["ux_review"] not in VALID_UX_REVIEW:
        raise ValueError(f"Invalid ux_review '{state['ux_review']}'.")
    if not isinstance(state["ux_paths"], list) or not all(isinstance(p, str) and p for p in state["ux_paths"]):
        raise ValueError("Invalid ux_paths: expected a list of non-empty strings.")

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

    if (
        state["artifacts_location"] == "specs-feature"
        and state["artifacts_retention"] == "cleanup"
    ):
        warnings.append(
            "artifacts_location=specs-feature keeps permanent reports under specs/; "
            "artifacts_retention=cleanup only removes the temporary .specify/refines-tmp/ directory."
        )

    state["effective_max_plan_review"] = eff_plan
    state["effective_max_implementation_review"] = eff_impl
    sources["effective_max_plan_review"] = "built-in"
    sources["effective_max_implementation_review"] = "built-in"

    return state, sources, warnings, task_description, overrides


def resolve(
    default_profile: str,
    user_config_path: Path,
    project_config_path: Path,
    raw_args: str,
    profile_explicit: bool = False,
) -> dict[str, Any]:
    state, _sources, warnings, task_description, overrides = _resolve_core(
        default_profile, user_config_path, project_config_path, raw_args, profile_explicit
    )

    explicit_slug = overrides.get("slug")
    if explicit_slug:
        slug = str(explicit_slug).strip()
        slug_source = "explicit"
    else:
        slug = _auto_slug(task_description)
        slug_source = "auto"

    summary_line = (
        f"Active: profile={state['profile']} | "
        f"reviews={state['reviews']} (plan:{state['effective_max_plan_review']}, "
        f"impl:{state['effective_max_implementation_review']}) | "
        f"subagents={state['subagents']} | "
        f"only_plan={str(state['only_plan']).lower()} | "
        f"auto_approve={str(state['auto_approve']).lower()} | "
        f"strictness={state['review_strictness']} | "
        f"ux={state['ux_review']} | "
        f"location={state['artifacts_location']}"
    )

    return {
        "ok": True,
        "config": state,
        "slug": slug,
        "slug_source": slug_source,
        "task_description": task_description,
        "warnings": warnings,
        "summary_line": summary_line,
    }


def cmd_inspect(
    default_profile: str,
    user_config_path: Path,
    project_config_path: Path,
    raw_args: str,
    profile_explicit: bool = False,
) -> dict[str, Any]:
    state, sources, warnings, _task, _overrides = _resolve_core(
        default_profile, user_config_path, project_config_path, raw_args, profile_explicit
    )
    return {
        "ok": True,
        "effective": state,
        "sources": sources,
        "warnings": warnings,
        "files": {
            "user": {"path": str(user_config_path), "exists": user_config_path.exists()},
            "project": {"path": str(project_config_path), "exists": project_config_path.exists()},
        },
    }


def _check_str_enum(key: str, value: Any, allowed: set[str]) -> None:
    if value is None:
        return
    if not isinstance(value, str) or value not in allowed:
        raise ValueError(f"Invalid {key}: {value!r}. Expected one of: {sorted(allowed)}")


def _check_bool(key: str, value: Any) -> None:
    if value is None:
        return
    if not isinstance(value, bool):
        raise ValueError(f"Invalid {key}: {value!r}. Expected true or false.")


def _check_int(key: str, value: Any) -> None:
    if value is None:
        return
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ValueError(f"Invalid {key}: {value!r}. Expected an integer >= 0 or null.")


def _validate_default_key(key: str, value: Any) -> None:
    if key not in BUILTIN_DEFAULTS:
        raise ValueError(f"Unknown configuration key '{key}'. Valid keys: {sorted(BUILTIN_DEFAULTS)}")
    if key == "profile":
        _check_str_enum(key, value, VALID_PROFILES)
    elif key in {"only_plan", "auto_approve"}:
        _check_bool(key, value)
    elif key == "reviews":
        _check_str_enum(key, value, VALID_REVIEWS)
    elif key in {"max_review", "max_plan_review", "max_implementation_review"}:
        _check_int(key, value)
    elif key == "subagents":
        _check_str_enum(key, value, VALID_SUBAGENTS)
    elif key == "artifacts_retention":
        _check_str_enum(key, value, VALID_RETENTION)
    elif key == "artifacts_location":
        _check_str_enum(key, value, VALID_ARTIFACTS_LOCATION)
    elif key == "review_strictness":
        _check_str_enum(key, value, VALID_STRICTNESS)
    elif key == "ux_review":
        _check_str_enum(key, value, VALID_UX_REVIEW)
    elif key == "ux_paths":
        if not isinstance(value, list) or not all(isinstance(p, str) and p for p in value):
            raise ValueError("Invalid ux_paths: expected a list of non-empty strings.")


def _format_yaml_value(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def cmd_set(key_value: str, target_path: Path, template_path: Path) -> dict[str, Any]:
    if "=" not in key_value:
        raise ValueError("--set expects KEY=VALUE.")
    key, _, raw_val = key_value.partition("=")
    key = key.strip()
    raw_val = raw_val.strip()

    if key in LIST_KEYS:
        return {
            "ok": False,
            "error": (
                f"List key '{key}' cannot be edited with --set; "
                "edit the YAML block and validate with --validate-file."
            ),
        }
    if key not in BUILTIN_DEFAULTS:
        raise ValueError(f"Unknown configuration key '{key}'. Valid keys: {sorted(BUILTIN_DEFAULTS)}")

    new_val = _parse_scalar(raw_val) if raw_val else None
    if new_val is None and key not in {"max_review", "max_plan_review", "max_implementation_review"}:
        raise ValueError(
            f"--set {key}= requires a value (null is only allowed for max_* keys)."
        )
    _validate_default_key(key, new_val)

    if not target_path.exists():
        if not template_path.is_file():
            raise ValueError(
                f"Target config {target_path} does not exist and template {template_path} is missing."
            )
        target_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(template_path, target_path)

    lines = target_path.read_text(encoding="utf-8").splitlines()
    new_line_value = _format_yaml_value(new_val)

    defaults_idx: int | None = None
    defaults_indent = 0
    for idx, line in enumerate(lines):
        m = re.match(r"^(\s*)defaults:\s*(#.*)?$", line)
        if m:
            defaults_idx = idx
            defaults_indent = len(m.group(1))
            break

    section_end = len(lines)
    if defaults_idx is not None:
        for idx in range(defaults_idx + 1, len(lines)):
            line = lines[idx]
            if not line.strip() or line.strip().startswith("#"):
                continue
            ind = len(line) - len(line.lstrip(" "))
            if ind <= defaults_indent:
                section_end = idx
                break

    key_idx: int | None = None
    old_val: Any = None
    if defaults_idx is not None:
        for idx in range(defaults_idx + 1, section_end):
            if re.match(rf"^\s+{re.escape(key)}\s*:", lines[idx]):
                key_idx = idx
                break

    if key_idx is not None:
        line = lines[key_idx]
        m = re.match(rf"^(\s*){re.escape(key)}\s*:(.*)$", line)
        indent_str = m.group(1)
        rest = m.group(2)
        comment = ""
        if "#" in rest:
            val_part = rest[: rest.index("#")]
            comment = "  " + rest[rest.index("#") :]
        else:
            val_part = rest
        old_val = _parse_scalar(val_part.strip()) if val_part.strip() else None
        lines[key_idx] = f"{indent_str}{key}: {new_line_value}{comment}"
    elif defaults_idx is not None:
        new_line = " " * (defaults_indent + 2) + f"{key}: {new_line_value}"
        lines.insert(section_end, new_line)
    else:
        if lines and lines[-1].strip():
            lines.append("")
        lines.extend(["defaults:", f"  {key}: {new_line_value}"])

    target_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return {
        "ok": True,
        "file": str(target_path),
        "key": key,
        "old": old_val,
        "new": new_val,
    }


def cmd_validate_file(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {"ok": False, "error": f"File not found: {path}"}
    try:
        cfg = load_simple_yaml(path)
    except ValueError as exc:
        return {"ok": False, "error": str(exc)}

    errors: list[str] = []
    for top_key in cfg:
        if top_key not in {"defaults", "profiles"}:
            errors.append(f"Unknown top-level key '{top_key}'.")

    defaults = cfg.get("defaults")
    if "defaults" in cfg and not isinstance(defaults, dict):
        errors.append("'defaults' must be a mapping.")
    elif isinstance(defaults, dict):
        for k, v in defaults.items():
            try:
                _validate_default_key(k, v)
            except ValueError as exc:
                errors.append(str(exc))

    profiles = cfg.get("profiles")
    if "profiles" in cfg and not isinstance(profiles, dict):
        errors.append("'profiles' must be a mapping.")
    elif isinstance(profiles, dict):
        for pname, pvals in profiles.items():
            if pname not in VALID_PROFILES:
                errors.append(f"Unknown profile '{pname}'.")
                continue
            if not isinstance(pvals, dict):
                errors.append(f"profiles.{pname} must be a mapping.")
                continue
            for k, v in pvals.items():
                if k not in PROFILE_KEYS:
                    errors.append(f"Unknown profile key '{k}' in profiles.{pname}.")
                    continue
                try:
                    if k == "reviews":
                        _check_str_enum(k, v, VALID_REVIEWS)
                    elif k == "review_strictness":
                        _check_str_enum(k, v, VALID_STRICTNESS)
                    else:
                        _check_int(k, v)
                except ValueError as exc:
                    errors.append(str(exc))

    if errors:
        return {"ok": False, "error": "; ".join(errors)}
    return {"ok": True}


def cmd_resolve_hooks(extensions_file: Path, event: str) -> dict[str, Any]:
    if event not in HOOK_EVENTS:
        raise ValueError(f"Unknown hook event '{event}'. Expected one of: {sorted(HOOK_EVENTS)}")
    if not extensions_file.is_file():
        return {"ok": True, "hooks": []}

    cfg = load_simple_yaml(extensions_file)
    hooks_root = cfg.get("hooks", {})
    entries = hooks_root.get(event, []) if isinstance(hooks_root, dict) else []
    if entries is None:
        entries = []
    if not isinstance(entries, list):
        raise ValueError(f"hooks.{event} must be a list of mappings in {extensions_file}.")

    hooks: list[str] = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError(f"hooks.{event}: expected a mapping entry, got {entry!r}.")
        command = entry.get("command")
        if not isinstance(command, str) or not command.strip():
            raise ValueError(f"hooks.{event}: every entry requires a non-empty 'command' string.")
        enabled = entry.get("enabled", True)
        if not isinstance(enabled, bool):
            raise ValueError(f"hooks.{event}: 'enabled' must be true or false.")
        if not enabled:
            continue
        condition = entry.get("condition", "")
        if not isinstance(condition, str):
            raise ValueError(f"hooks.{event}: 'condition' must be a string.")
        if condition.strip():
            continue
        hooks.append("/" + command.strip().replace(".", "-"))
    return {"ok": True, "hooks": hooks}


def main() -> int:
    parser = argparse.ArgumentParser(description="Resolve speckit.refine configuration.")
    parser.add_argument("--default-profile", default="standard")
    parser.add_argument("--user-config", default=str(Path.home() / ".specify" / "refine.yml"))
    parser.add_argument("--project-config", default=".specify/refine.yml")
    parser.add_argument("--args", default="")
    parser.add_argument(
        "--profile-explicit",
        action="store_true",
        help="Invoked from a concrete quick/standard/careful command; YAML defaults.profile must not override it.",
    )
    parser.add_argument("--inspect", action="store_true", help="Print effective config with per-key sources.")
    parser.add_argument("--set", metavar="KEY=VALUE", help="Set a scalar defaults key in the target config file.")
    parser.add_argument("--scope", choices=["project", "user"], default="project")
    parser.add_argument(
        "--template",
        default=str(Path(__file__).resolve().parent.parent / "templates" / "refine.yml.example"),
    )
    parser.add_argument("--validate-file", metavar="PATH")
    parser.add_argument("--resolve-hooks", action="store_true")
    parser.add_argument("--extensions-file", default=".specify/extensions.yml")
    parser.add_argument("--event", default="before_refine_plan")
    args = parser.parse_args()

    try:
        if args.set is not None:
            target = Path(args.user_config) if args.scope == "user" else Path(args.project_config)
            result = cmd_set(args.set, target, Path(args.template))
        elif args.validate_file is not None:
            result = cmd_validate_file(Path(args.validate_file))
        elif args.resolve_hooks:
            result = cmd_resolve_hooks(Path(args.extensions_file), args.event)
        elif args.inspect:
            result = cmd_inspect(
                args.default_profile,
                Path(args.user_config),
                Path(args.project_config),
                args.args,
                args.profile_explicit,
            )
        else:
            result = resolve(
                default_profile=args.default_profile,
                user_config_path=Path(args.user_config),
                project_config_path=Path(args.project_config),
                raw_args=args.args,
                profile_explicit=args.profile_explicit,
            )
        print(json.dumps(result, indent=2))
        return 0 if result.get("ok") else 2
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2))
        return 2


if __name__ == "__main__":
    sys.exit(main())



