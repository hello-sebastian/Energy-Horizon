#!/usr/bin/env python3
"""Deterministic guardrails for Plan-Artifact-Only isolation and SSOT hygiene."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

FORBIDDEN_SSOT_PATTERNS = [
    re.compile(r"^#{1,6}\s+(change\s+history|changelog|patch\s+notes|revision\s+history|release\s+notes)\b", re.I),
    re.compile(r"^#{1,6}\s+update\s+\d{4}-\d{2}-\d{2}\b", re.I),
    re.compile(r"^\*\*patch\s+note\*\*:", re.I),
]


def _sha256(path: Path) -> str | None:
    if not path.exists() or not path.is_file():
        return None
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def cmd_check_plan_only(args: argparse.Namespace) -> int:
    repo_root = Path(args.repo_root).resolve()
    workspace_dir = Path(args.workspace).resolve()
    baseline_path = workspace_dir / "baseline.json"

    if not baseline_path.exists():
        print(json.dumps({"ok": False, "error": f"Missing baseline file: {baseline_path}"}))
        return 1

    baseline = json.loads(baseline_path.read_text(encoding="utf-8"))
    if not baseline.get("git_available"):
        print(json.dumps({"ok": True, "warning": "Git unavailable; skipped working-tree diff check."}))
        return 0

    try:
        proc = subprocess.run(
            ["git", "status", "--porcelain"],
            cwd=repo_root,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        print(json.dumps({"ok": True, "warning": "Git unavailable; skipped working-tree diff check."}))
        return 0
    baseline_files: dict[str, str | None] = baseline.get("files", {})
    allowed_prefixes = (".specify/refines/", ".specify/.gitignore", ".gitignore", ".specify/")

    violations: list[dict[str, str]] = []
    for line in proc.stdout.splitlines():
        if len(line) < 4:
            continue
        rel_path = line[3:].strip().strip('"')
        if " -> " in rel_path:
            rel_path = rel_path.split(" -> ", 1)[1]

        if rel_path in {".specify/", ".specify/.gitignore", ".gitignore"} or rel_path.startswith(".specify/refines/"):
            continue

        current_hash = _sha256(repo_root / rel_path)
        if rel_path not in baseline_files:
            violations.append({"file": rel_path, "reason": "Modified or created during planning phase"})
        elif baseline_files[rel_path] != current_hash:
            violations.append({"file": rel_path, "reason": "Pre-existing dirty file was further modified during planning"})

    ok = len(violations) == 0
    print(json.dumps({"ok": ok, "violations": violations}, indent=2))
    return 0 if ok else 1


def cmd_check_ssot(args: argparse.Namespace) -> int:
    feature_dir = Path(args.feature_dir)
    target_files = [feature_dir / "spec.md", feature_dir / "plan.md", feature_dir / "tasks.md"]

    violations: list[dict[str, Any]] = []
    for tf in target_files:
        if not tf.exists():
            continue
        for idx, line in enumerate(tf.read_text(encoding="utf-8").splitlines(), start=1):
            stripped = line.strip()
            for pat in FORBIDDEN_SSOT_PATTERNS:
                if pat.search(stripped):
                    violations.append(
                        {
                            "file": str(tf),
                            "line": idx,
                            "content": stripped,
                            "reason": "Forbidden changelog/patch-note section in SSOT artifact.",
                        }
                    )

    ok = len(violations) == 0
    print(json.dumps({"ok": ok, "violations": violations}, indent=2))
    return 0 if ok else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Guardrail checks for speckit.refine.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_plan = sub.add_parser("check-plan-only")
    p_plan.add_argument("--repo-root", default=".")
    p_plan.add_argument("--workspace", required=True)
    p_plan.set_defaults(func=cmd_check_plan_only)

    p_ssot = sub.add_parser("check-ssot")
    p_ssot.add_argument("--feature-dir", required=True)
    p_ssot.set_defaults(func=cmd_check_ssot)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
