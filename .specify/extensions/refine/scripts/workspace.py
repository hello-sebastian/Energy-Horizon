#!/usr/bin/env python3
"""Workspace and plan-artifact lifecycle manager for speckit.refine."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

TASK_ID_RE = re.compile(r"\*\*\[(T-\d+)\]\*\*|\[(T-\d+)\]")


def slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", text.strip().lower()).strip("-")
    return cleaned[:48] or "refinement"


def _file_fingerprint(path: Path) -> str | None:
    if not path.exists() or not path.is_file():
        return None
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def capture_git_baseline(repo_root: Path) -> dict[str, Any]:
    """Capture current git dirty files and their hashes before planning starts."""
    try:
        proc = subprocess.run(
            ["git", "status", "--porcelain"],
            cwd=repo_root,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        return {"git_available": False, "files": {}}
    if proc.returncode != 0:
        return {"git_available": False, "files": {}}

    files: dict[str, str | None] = {}
    for line in proc.stdout.splitlines():
        if len(line) < 4:
            continue
        rel_path = line[3:].strip().strip('"')
        if " -> " in rel_path:
            rel_path = rel_path.split(" -> ", 1)[1]
        files[rel_path] = _file_fingerprint(repo_root / rel_path)

    return {"git_available": True, "files": files}


def ensure_gitignored(repo_root: Path) -> None:
    """Ensure .specify/refines/ is gitignored so temporary plans never pollute SSOT."""
    try:
        check = subprocess.run(
            ["git", "check-ignore", "-q", ".specify/refines"],
            cwd=repo_root,
            capture_output=True,
            check=False,
        )
        if check.returncode == 0:
            return
    except FileNotFoundError:
        pass

    specify_dir = repo_root / ".specify"
    if specify_dir.is_dir():
        gitignore = specify_dir / ".gitignore"
        entry = "refines/\n"
    else:
        gitignore = repo_root / ".gitignore"
        entry = ".specify/refines/\n"

    existing = gitignore.read_text(encoding="utf-8") if gitignore.exists() else ""
    if entry.strip() not in existing.splitlines():
        prefix = "" if (not existing or existing.endswith("\n")) else "\n"
        gitignore.write_text(existing + prefix + entry, encoding="utf-8")


def cmd_init(args: argparse.Namespace) -> int:
    repo_root = Path(args.repo_root).resolve()
    template_path = Path(args.template).resolve()
    date_prefix = datetime.now(timezone.utc).strftime("%Y%m%d")
    clean_slug = slugify(args.slug)
    workspace_dir = repo_root / ".specify" / "refines" / f"{date_prefix}-{clean_slug}"
    reviews_dir = workspace_dir / "reviews"
    reviews_dir.mkdir(parents=True, exist_ok=True)

    ensure_gitignored(repo_root)

    baseline = capture_git_baseline(repo_root)
    (workspace_dir / "baseline.json").write_text(json.dumps(baseline, indent=2), encoding="utf-8")

    template_text = template_path.read_text(encoding="utf-8")
    created_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rendered = (
        template_text.replace("{{SLUG}}", clean_slug)
        .replace("{{CREATED_AT}}", created_at)
        .replace("{{FEATURE_DIR}}", args.feature_dir)
        .replace("{{PROFILE}}", args.profile)
    )

    plan_path = workspace_dir / "plan.md"
    plan_path.write_text(rendered, encoding="utf-8")

    print(
        json.dumps(
            {
                "ok": True,
                "workspace_dir": str(workspace_dir.relative_to(repo_root)),
                "plan_path": str(plan_path.relative_to(repo_root)),
                "reviews_dir": str(reviews_dir.relative_to(repo_root)),
            },
            indent=2,
        )
    )
    return 0


def cmd_set_status(args: argparse.Namespace) -> int:
    plan_path = Path(args.plan)
    text = plan_path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, flags=re.DOTALL)
    if not m:
        print(json.dumps({"ok": False, "error": "Missing YAML frontmatter in plan.md"}))
        return 1

    fm_lines = m.group(1).splitlines()
    body = m.group(2)
    updated_lines: list[str] = []

    for line in fm_lines:
        if args.status and line.startswith("status:"):
            updated_lines.append(f"status: {args.status}")
        elif args.approved_by and line.startswith("approved_by:"):
            updated_lines.append(f"approved_by: {args.approved_by}")
        elif args.bump_plan_iter and line.startswith("plan_review_iter:"):
            cur = int(line.split(":", 1)[1].strip())
            updated_lines.append(f"plan_review_iter: {cur + 1}")
        elif args.bump_impl_iter and line.startswith("impl_review_iter:"):
            cur = int(line.split(":", 1)[1].strip())
            updated_lines.append(f"impl_review_iter: {cur + 1}")
        else:
            updated_lines.append(line)

    plan_path.write_text("---\n" + "\n".join(updated_lines) + "\n---\n" + body, encoding="utf-8")
    print(json.dumps({"ok": True, "plan_path": str(plan_path)}))
    return 0


def cmd_verify_checked(args: argparse.Namespace) -> int:
    plan_path = Path(args.plan)
    lines = plan_path.read_text(encoding="utf-8").splitlines()

    unchecked: list[dict[str, Any]] = []
    structural_errors: list[dict[str, Any]] = []
    checked_count = 0
    skipped_count = 0
    seen_task_ids: dict[str, int] = {}
    phase_count = 0

    for idx, line in enumerate(lines, start=1):
        stripped = line.strip()
        if re.match(r"^###\s+Phase\s+\d+", stripped, re.I):
            phase_count += 1

        is_checkbox = False
        if re.match(r"^-\s*\[\s\]\s+", stripped):
            is_checkbox = True
            unchecked.append({"line": idx, "item": stripped})
        elif re.match(r"^-\s*\[[xX]\]\s+", stripped):
            is_checkbox = True
            checked_count += 1
        elif re.match(r"^-\s*\[-\]\s+", stripped):
            is_checkbox = True
            if "SKIPPED:" not in stripped:
                unchecked.append(
                    {"line": idx, "item": stripped, "reason": "Skipped item must include 'SKIPPED: <reason>'"}
                )
            else:
                skipped_count += 1

        if is_checkbox:
            tm = TASK_ID_RE.search(stripped)
            if tm:
                tid = tm.group(1) or tm.group(2)
                if tid in seen_task_ids:
                    structural_errors.append(
                        {
                            "line": idx,
                            "task_id": tid,
                            "reason": f"Duplicate task ID '{tid}' (first seen on line {seen_task_ids[tid]})",
                        }
                    )
                else:
                    seen_task_ids[tid] = idx

    total_tasks = checked_count + skipped_count + len(unchecked)
    if total_tasks == 0:
        structural_errors.append({"line": 0, "reason": "No executable checklist tasks found in plan."})

    ok = len(unchecked) == 0 and len(structural_errors) == 0
    print(
        json.dumps(
            {
                "ok": ok,
                "checked": checked_count,
                "skipped": skipped_count,
                "phases": phase_count,
                "task_ids_count": len(seen_task_ids),
                "unchecked_count": len(unchecked),
                "unchecked": unchecked,
                "structural_errors": structural_errors,
            },
            indent=2,
        )
    )
    return 0 if ok else 1


def _extract_blockers(review_files: list[Path]) -> list[str]:
    blockers: list[str] = []
    for rf in review_files:
        if not rf.exists():
            continue
        for line in rf.read_text(encoding="utf-8").splitlines():
            s = line.strip()
            if s.startswith("- [BLOCKER]"):
                normalized = re.sub(r"\[ID:\s*[^\]]+\]\s*", "", s)
                blockers.append(normalized.lower())
    return sorted(set(blockers))


def cmd_check_stagnation(args: argparse.Namespace) -> int:
    reviews_dir = Path(args.reviews_dir)
    cur = args.current_iter
    if cur < 2:
        print(json.dumps({"stagnated": False, "reason": "Fewer than 2 iterations completed."}))
        return 0

    prev_files = sorted(reviews_dir.glob(f"{args.stage}-iter-{cur - 1}*.md"))
    curr_files = sorted(reviews_dir.glob(f"{args.stage}-iter-{cur}*.md"))

    prev_blockers = _extract_blockers(prev_files)
    curr_blockers = _extract_blockers(curr_files)

    repeated = sorted(set(prev_blockers).intersection(curr_blockers))
    if repeated:
        print(
            json.dumps(
                {
                    "stagnated": True,
                    "reason": "Identical BLOCKER(s) persisted across two consecutive review iterations.",
                    "repeated_blockers": repeated,
                },
                indent=2,
            )
        )
        return 0

    if len(curr_blockers) > len(prev_blockers) and len(prev_blockers) > 0:
        print(
            json.dumps(
                {
                    "stagnated": True,
                    "reason": f"BLOCKER count increased from {len(prev_blockers)} to {len(curr_blockers)}.",
                    "repeated_blockers": [],
                },
                indent=2,
            )
        )
        return 0

    print(json.dumps({"stagnated": False, "reason": "Progress detected."}))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Workspace manager for speckit.refine.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_init = sub.add_parser("init")
    p_init.add_argument("--repo-root", default=".")
    p_init.add_argument("--template", required=True)
    p_init.add_argument("--slug", required=True)
    p_init.add_argument("--feature-dir", required=True)
    p_init.add_argument("--profile", default="standard")
    p_init.set_defaults(func=cmd_init)

    p_status = sub.add_parser("set-status")
    p_status.add_argument("--plan", required=True)
    p_status.add_argument("--status")
    p_status.add_argument("--approved-by")
    p_status.add_argument("--bump-plan-iter", action="store_true")
    p_status.add_argument("--bump-impl-iter", action="store_true")
    p_status.set_defaults(func=cmd_set_status)

    p_verify = sub.add_parser("verify-checked")
    p_verify.add_argument("--plan", required=True)
    p_verify.set_defaults(func=cmd_verify_checked)

    p_stag = sub.add_parser("check-stagnation")
    p_stag.add_argument("--reviews-dir", required=True)
    p_stag.add_argument("--stage", choices=["plan", "impl"], required=True)
    p_stag.add_argument("--current-iter", type=int, required=True)
    p_stag.set_defaults(func=cmd_check_stagnation)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
