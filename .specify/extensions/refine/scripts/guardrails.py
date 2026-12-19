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
    # Inline changelog-style phrases smuggled into prose. Deliberately NOT
    # matching "changed from ... to" — state-machine descriptions use it legally.
    re.compile(r"\bupdated\s+on\s+\d{4}-\d{2}-\d{2}\b", re.I),
    re.compile(r"\bpreviously\b.{0,80}\bnow\b", re.I),
]


def _added_lines_from_diff(repo_root: Path, rel_path: str) -> list[tuple[int, str]] | None:
    """Return (new-file line number, text) for lines added vs HEAD.

    None means the diff could not be used (no git, no commits, etc.) and the
    caller must fall back to scanning the whole file.
    """
    try:
        proc = subprocess.run(
            ["git", "diff", "HEAD", "-U0", "--", rel_path],
            cwd=repo_root,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        return None
    if proc.returncode != 0:
        return None

    results: list[tuple[int, str]] = []
    new_no = 0
    for line in proc.stdout.splitlines():
        hunk = re.match(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@", line)
        if hunk:
            new_no = int(hunk.group(1)) - 1
            continue
        if line.startswith("+++") or line.startswith("---"):
            continue
        if line.startswith("+"):
            new_no += 1
            results.append((new_no, line[1:]))
        elif line.startswith("-"):
            continue
        else:
            new_no += 1
    return results


def _sha256(path: Path) -> str | None:
    if not path.exists() or not path.is_file():
        return None
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def cmd_check_plan_only(args: argparse.Namespace) -> int:
    repo_root = Path(args.repo_root).resolve()
    workspace_dir = Path(args.workspace).resolve()

    if args.tmp_dir:
        baseline_path = Path(args.tmp_dir)
        if not baseline_path.is_absolute():
            baseline_path = repo_root / baseline_path
        baseline_path = baseline_path / "baseline.json"
    else:
        # Backward compatibility: baseline.json used to live inside the workspace.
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
            ["git", "status", "--porcelain", "-uall"],
            cwd=repo_root,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        print(json.dumps({"ok": True, "warning": "Git unavailable; skipped working-tree diff check."}))
        return 0
    baseline_files: dict[str, str | None] = baseline.get("files", {})

    # Allowed paths are derived from the actual workspace location instead of a
    # hardcoded prefix list, so specs/<feature>/refines/ and .specify/refines/
    # both work.
    allowed_prefixes: list[str] = []
    try:
        allowed_prefixes.append(workspace_dir.relative_to(repo_root).as_posix() + "/")
    except ValueError:
        pass
    allowed_prefixes.append(".specify/refines-tmp/")
    allowed_files = {".gitignore", ".specify/.gitignore"}

    violations: list[dict[str, str]] = []
    for line in proc.stdout.splitlines():
        if len(line) < 4:
            continue
        rel_path = line[3:].strip().strip('"')
        if " -> " in rel_path:
            rel_path = rel_path.split(" -> ", 1)[1]

        if rel_path in allowed_files or any(rel_path.startswith(pref) for pref in allowed_prefixes):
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

    # Resolve the repo root once so per-file diffs run against HEAD.
    repo_root: Path | None = None
    try:
        proc = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=feature_dir.resolve(),
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            repo_root = Path(proc.stdout.strip()).resolve()
    except FileNotFoundError:
        repo_root = None

    def _is_tracked(rel_path: str) -> bool:
        if repo_root is None:
            return False
        try:
            proc = subprocess.run(
                ["git", "ls-files", "--error-unmatch", "--", rel_path],
                cwd=repo_root,
                capture_output=True,
                check=False,
            )
        except FileNotFoundError:
            return False
        return proc.returncode == 0

    violations: list[dict[str, Any]] = []
    for tf in target_files:
        if not tf.exists():
            continue

        # Prefer scanning only lines added since HEAD; fall back to the whole
        # file when git is unavailable, the repo has no commits, or the file
        # is untracked.
        scan: list[tuple[int, str]] | None = None
        if repo_root is not None:
            try:
                rel_path = tf.resolve().relative_to(repo_root).as_posix()
            except ValueError:
                rel_path = None
            if rel_path and _is_tracked(rel_path):
                scan = _added_lines_from_diff(repo_root, rel_path)

        if scan is None:
            scan = list(enumerate(tf.read_text(encoding="utf-8").splitlines(), start=1))

        for idx, line in scan:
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
    p_plan.add_argument("--tmp-dir", default=None)
    p_plan.set_defaults(func=cmd_check_plan_only)

    p_ssot = sub.add_parser("check-ssot")
    p_ssot.add_argument("--feature-dir", required=True)
    p_ssot.set_defaults(func=cmd_check_ssot)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
