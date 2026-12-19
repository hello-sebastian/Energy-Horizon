#!/usr/bin/env python3
"""Workspace and plan-artifact lifecycle manager for speckit.refine."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

TASK_ID_RE = re.compile(r"\*\*\[(T-\d+)\]\*\*|\[(T-\d+)\]")

VALID_ROLES = {
    "plan-unified",
    "plan-architect",
    "plan-qa",
    "plan-ssot",
    "plan-ux",
    "code-unified",
    "code-architect",
    "code-qa",
    "code-ssot",
    "code-ux",
}
VALID_VERDICTS = {"APPROVED", "CHANGES_REQUESTED", "ESCALATE_TO_FULL_SDD"}
REVIEW_FILE_RE = re.compile(r"^(plan|impl)-iter-(\d+)-([a-z0-9-]+)\.md$")

STATUS_NEXT_STATE = {
    "drafting": "State 3",
    "plan_review": "State 4",
    "plan_approved": "State 5",
    "plan_completed_only_plan": "State 5",
    "approved": "State 6",
    "implementing": "State 6",
    "impl_review": "State 7",
    "needs_human_decision": "Human Decision Gate",
    "completed": "completed",
    "escalated": "escalated",
}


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
            ["git", "status", "--porcelain", "-uall"],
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


def _existing_refine_dir_names(repo_root: Path) -> set[str]:
    names: set[str] = set()
    specs_root = repo_root / "specs"
    if specs_root.is_dir():
        for refines in specs_root.glob("**/refines"):
            if refines.is_dir():
                names.update(p.name for p in refines.iterdir() if p.is_dir())
    hidden_root = repo_root / ".specify" / "refines"
    if hidden_root.is_dir():
        names.update(p.name for p in hidden_root.iterdir() if p.is_dir())
    return names


def ensure_unique_slug(repo_root: Path, date_prefix: str, base_slug: str) -> str:
    """Return a repo-unique refine directory name for date_prefix + base_slug."""
    existing = _existing_refine_dir_names(repo_root)
    base_name = f"{date_prefix}-{base_slug}"
    if base_name not in existing and not any(n.endswith("-" + base_slug) for n in existing):
        return base_name
    n = 2
    while True:
        candidate = f"{base_name}-{n}"
        if candidate not in existing:
            return candidate
        n += 1


def ensure_gitignored(repo_root: Path, artifacts_location: str = "specs-feature") -> None:
    """Ensure refine artifact dirs are gitignored so they never pollute SSOT."""
    local_entries = ["refines-tmp/"]
    if artifacts_location == "specify-hidden":
        local_entries.insert(0, "refines/")

    specify_dir = repo_root / ".specify"
    specify_dir.mkdir(parents=True, exist_ok=True)
    gitignore = specify_dir / ".gitignore"
    existing = gitignore.read_text(encoding="utf-8") if gitignore.exists() else ""
    lines = existing.splitlines()
    missing = [entry for entry in local_entries if entry not in lines]
    if missing:
        prefix = "" if (not existing or existing.endswith("\n")) else "\n"
        gitignore.write_text(existing + prefix + "\n".join(missing) + "\n", encoding="utf-8")


def cmd_init(args: argparse.Namespace) -> int:
    repo_root = Path(args.repo_root).resolve()
    template_path = Path(args.template).resolve()
    date_prefix = datetime.now(timezone.utc).strftime("%Y%m%d")
    clean_slug = slugify(args.slug)
    leaf = ensure_unique_slug(repo_root, date_prefix, clean_slug)

    if args.artifacts_location == "specs-feature":
        workspace_dir = repo_root / args.feature_dir / "refines" / leaf
        tmp_dir = repo_root / ".specify" / "refines-tmp" / leaf
    else:
        workspace_dir = repo_root / ".specify" / "refines" / leaf
        tmp_dir = workspace_dir

    reviews_dir = workspace_dir / "reviews"
    reviews_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)

    ensure_gitignored(repo_root, args.artifacts_location)

    baseline = capture_git_baseline(repo_root)
    (tmp_dir / "baseline.json").write_text(json.dumps(baseline, indent=2), encoding="utf-8")

    template_text = template_path.read_text(encoding="utf-8")
    created_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rendered = (
        template_text.replace("{{SLUG}}", clean_slug)
        .replace("{{CREATED_AT}}", created_at)
        .replace("{{FEATURE_DIR}}", args.feature_dir)
        .replace("{{PROFILE}}", args.profile)
        .replace("{{ARTIFACTS_LOCATION}}", args.artifacts_location)
        .replace("{{STRICTNESS}}", args.strictness)
        .replace("{{UX_REVIEW}}", args.ux_review)
    )

    plan_path = workspace_dir / "plan.md"
    plan_path.write_text(rendered, encoding="utf-8")

    def rel(p: Path) -> str:
        return p.relative_to(repo_root).as_posix()

    print(
        json.dumps(
            {
                "ok": True,
                "workspace_dir": rel(workspace_dir),
                "plan_path": rel(plan_path),
                "reviews_dir": rel(reviews_dir),
                "tmp_dir": rel(tmp_dir),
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
    checked_test_task = False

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
            if "[TEST]" in stripped:
                checked_test_task = True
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

    # Execution Log gate: only relevant when at least one [TEST] task was checked.
    # Plans where every [TEST] task is legitimately SKIPPED pass without a log entry.
    if checked_test_task:
        in_log = False
        for idx, line in enumerate(lines, start=1):
            stripped = line.strip()
            if re.match(r"^##\s+Execution Log", stripped, re.I):
                in_log = True
                continue
            if not in_log:
                continue
            if stripped.startswith("## "):
                break
            m = re.match(r"^-\s*\*\*Tests Run:\*\*\s*(.*)$", stripped)
            if m:
                value = m.group(1).strip().strip("_").lower()
                if not value or value == "pending":
                    structural_errors.append(
                        {
                            "line": idx,
                            "reason": "Execution Log '- **Tests Run:**' is still pending while checked [TEST] tasks exist.",
                        }
                    )
                    break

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


def _extract_blocker_details(review_files: list[Path]) -> tuple[list[str], set[str]]:
    texts: list[str] = []
    ids: set[str] = set()
    for rf in review_files:
        if not rf.exists():
            continue
        for line in rf.read_text(encoding="utf-8").splitlines():
            s = line.strip()
            if s.startswith("- [BLOCKER]"):
                texts.append(re.sub(r"\[ID:\s*[^\]]+\]\s*", "", s).lower())
                m = re.search(r"\[ID:\s*([^\]]+)\]", s)
                if m:
                    ids.add(m.group(1).strip())
    return sorted(set(texts)), ids


def _word_set(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) >= 3}


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def cmd_check_stagnation(args: argparse.Namespace) -> int:
    reviews_dir = Path(args.reviews_dir)
    cur = args.current_iter
    if cur < 2:
        print(json.dumps({"stagnated": False, "reason": "Fewer than 2 iterations completed."}))
        return 0

    prev_files = sorted(reviews_dir.glob(f"{args.stage}-iter-{cur - 1}*.md"))
    curr_files = sorted(reviews_dir.glob(f"{args.stage}-iter-{cur}*.md"))

    prev_texts, prev_ids = _extract_blocker_details(prev_files)
    curr_texts, curr_ids = _extract_blocker_details(curr_files)

    repeated = sorted(set(prev_texts).intersection(curr_texts))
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

    repeated_ids = sorted(prev_ids.intersection(curr_ids))
    if repeated_ids:
        print(
            json.dumps(
                {
                    "stagnated": True,
                    "reason": f"Blocker ID(s) {', '.join(repeated_ids)} reappeared in a later iteration.",
                    "repeated_blockers": repeated,
                },
                indent=2,
            )
        )
        return 0

    prev_word_sets = [_word_set(t) for t in prev_texts]
    for ct in curr_texts:
        curr_words = _word_set(ct)
        for pt, prev_words in zip(prev_texts, prev_word_sets):
            if _jaccard(prev_words, curr_words) >= 0.65:
                print(
                    json.dumps(
                        {
                            "stagnated": True,
                            "reason": (
                                "Paraphrased BLOCKER(s) with >= 0.65 word similarity persisted across "
                                "two consecutive review iterations."
                            ),
                            "repeated_blockers": repeated,
                            "similar_pair": [pt, ct],
                        },
                        indent=2,
                    )
                )
                return 0

    if len(curr_texts) > len(prev_texts) and len(prev_texts) > 0:
        print(
            json.dumps(
                {
                    "stagnated": True,
                    "reason": f"BLOCKER count increased from {len(prev_texts)} to {len(curr_texts)}.",
                    "repeated_blockers": [],
                },
                indent=2,
            )
        )
        return 0

    print(json.dumps({"stagnated": False, "reason": "Progress detected."}))
    return 0


def _parse_review_file(path: Path) -> dict[str, Any] | None:
    text = path.read_text(encoding="utf-8")

    def header(name: str) -> str | None:
        m = re.search(rf"^{name}:\s*(.+?)\s*$", text, re.M)
        return m.group(1) if m else None

    stage = header("STAGE")
    iteration_raw = header("ITERATION")
    role = header("ROLE")
    valid_iter = iteration_raw is not None and re.fullmatch(r"\d+", iteration_raw) is not None

    if stage not in {"plan", "impl"} or not valid_iter or role not in VALID_ROLES:
        # Fall back to the deterministic <stage>-iter-<n>-<role>.md naming scheme.
        m = REVIEW_FILE_RE.match(path.name)
        if m:
            if stage not in {"plan", "impl"}:
                stage = m.group(1)
            if not valid_iter:
                iteration_raw = m.group(2)
                valid_iter = True
            if role not in VALID_ROLES:
                role = m.group(3)

    if stage not in {"plan", "impl"} or not valid_iter or role not in VALID_ROLES:
        return None

    return {
        "file": path.name,
        "stage": stage,
        "iteration": int(iteration_raw),  # type: ignore[arg-type]
        "role": role,
        "verdict": header("VERDICT"),
        "blockers": [ln.strip() for ln in text.splitlines() if ln.strip().startswith("- [BLOCKER]")],
        "warnings": [ln.strip() for ln in text.splitlines() if ln.strip().startswith("- [WARN]")],
    }


def cmd_validate_review(args: argparse.Namespace) -> int:
    path = Path(args.file)
    errors: list[str] = []
    if not path.is_file():
        print(
            json.dumps(
                {"ok": False, "verdict": None, "blockers_count": 0, "warnings_count": 0,
                 "errors": [f"File not found: {path}"]},
                indent=2,
            )
        )
        return 1

    text = path.read_text(encoding="utf-8")

    def header(name: str) -> str | None:
        m = re.search(rf"^{name}:\s*(.+?)\s*$", text, re.M)
        return m.group(1) if m else None

    verdict = header("VERDICT")
    role = header("ROLE")
    stage = header("STAGE")
    iteration = header("ITERATION")

    if verdict not in VALID_VERDICTS:
        errors.append(f"VERDICT must be one of {sorted(VALID_VERDICTS)}, got {verdict!r}.")
    if role not in VALID_ROLES:
        errors.append(f"ROLE must be one of the 10 refine roles, got {role!r}.")
    if stage not in {"plan", "impl"}:
        errors.append(f"STAGE must be 'plan' or 'impl', got {stage!r}.")
    if iteration is None or re.fullmatch(r"\d+", iteration) is None or int(iteration) < 1:
        errors.append(f"ITERATION must be an integer >= 1, got {iteration!r}.")

    sections: dict[str, list[str]] = {}
    current: str | None = None
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("### "):
            current = s
            sections.setdefault(current, [])
            continue
        if current is not None:
            sections[current].append(line)

    for required in ("### Blockers", "### Warnings", "### Notes"):
        if required not in sections:
            errors.append(f"Missing required section '{required}'.")

    blockers_count = 0
    for line in sections.get("### Blockers", []):
        s = line.strip()
        if not s:
            continue
        if re.match(r"^-\s*\[BLOCKER\]\s*\[ID:\s*[^\]]+\]", s):
            blockers_count += 1
        elif s.startswith("-") and "blocker" in s.lower():
            errors.append(
                f"Malformed blocker line in '### Blockers' (expected '- [BLOCKER] [ID: ...]'): {s}"
            )

    warnings_count = sum(
        1 for line in sections.get("### Warnings", []) if line.strip().startswith("-")
    )

    ok = not errors
    print(
        json.dumps(
            {
                "ok": ok,
                "verdict": verdict,
                "blockers_count": blockers_count,
                "warnings_count": warnings_count,
                "errors": errors,
            },
            indent=2,
        )
    )
    return 0 if ok else 1


def _blocker_key(line: str) -> str:
    return re.sub(r"\[ID:\s*[^\]]+\]\s*", "", line).lower().strip()


def cmd_summarize_reviews(args: argparse.Namespace) -> int:
    reviews_dir = Path(args.reviews_dir)
    stage_filter = args.stage

    entries: dict[str, dict[int, dict[str, dict[str, Any]]]] = {"plan": {}, "impl": {}}
    for path in sorted(reviews_dir.glob("*.md")):
        parsed = _parse_review_file(path)
        if parsed is None:
            continue
        if stage_filter != "all" and parsed["stage"] != stage_filter:
            continue
        entries[parsed["stage"]].setdefault(parsed["iteration"], {})[parsed["role"]] = parsed

    # Selective retry inheritance: a role missing from iteration N because it was
    # APPROVED in an earlier iteration K and never retried shows as APPROVED (from iter K).
    for stage, stage_map in entries.items():
        if not stage_map:
            continue
        max_iter = max(stage_map)
        all_roles = {role for im in stage_map.values() for role in im}
        for n in range(2, max_iter + 1):
            iter_map = stage_map.setdefault(n, {})
            for role in sorted(all_roles):
                if role in iter_map:
                    continue
                last_actual: tuple[int, dict[str, Any]] | None = None
                for cand in range(n - 1, 0, -1):
                    entry = stage_map.get(cand, {}).get(role)
                    if entry and "inherited_from" not in entry:
                        last_actual = (cand, entry)
                        break
                if last_actual and last_actual[1].get("verdict") == "APPROVED":
                    k = last_actual[0]
                    iter_map[role] = {
                        "file": None,
                        "stage": stage,
                        "iteration": n,
                        "role": role,
                        "verdict": f"APPROVED (from iter {k})",
                        "blockers": [],
                        "warnings": [],
                        "inherited_from": k,
                    }

    stage_order = ["plan", "impl"] if stage_filter == "all" else [stage_filter]
    rows: list[tuple[str, int, str, dict[str, Any]]] = []
    for stage in stage_order:
        stage_map = entries.get(stage, {})
        for n in sorted(stage_map):
            for role in sorted(stage_map[n]):
                rows.append((stage, n, role, stage_map[n][role]))

    md: list[str] = ["## Review Summary", ""]
    md.append("| Stage | Iter | Role | Verdict | Blockers | Warnings |")
    md.append("|-------|------|------|---------|----------|----------|")
    if rows:
        for stage, n, role, e in rows:
            md.append(
                f"| {stage} | {n} | {role} | {e.get('verdict') or 'UNKNOWN'} "
                f"| {len(e.get('blockers', []))} | {len(e.get('warnings', []))} |"
            )
    else:
        md.append("| _(no reviews found)_ |  |  |  |  |  |")
    md.append("")

    md.append("### Blockers")
    md.append("")
    blocker_rows = [(stage, n, role, b) for stage, n, role, e in rows for b in e.get("blockers", [])]
    if not blocker_rows:
        md.append("- None.")
    else:
        for stage, n, role, b in blocker_rows:
            stage_map = entries.get(stage, {})
            role_iters = [cand for cand in stage_map if role in stage_map[cand]]
            role_latest = max(role_iters) if role_iters else n
            key = _blocker_key(b)
            latest_entry = stage_map.get(role_latest, {}).get(role)
            latest_texts = {
                _blocker_key(tb) for tb in (latest_entry.get("blockers", []) if latest_entry else [])
            }
            status = "open"
            if key not in latest_texts:
                for cand in range(n + 1, role_latest + 1):
                    entry = stage_map.get(cand, {}).get(role)
                    cand_texts = {_blocker_key(tb) for tb in (entry.get("blockers", []) if entry else [])}
                    if key not in cand_texts:
                        status = f"resolved by iter {cand}"
                        break
            text = b[2:].strip() if b.startswith("- ") else b
            md.append(f"- {text} ({stage} iter {n}, {role}: {status})")
    md.append("")

    md.append("### Open Warnings")
    md.append("")
    role_latest_iter: dict[tuple[str, str], int] = {}
    for stage, n, role, _e in rows:
        k = (stage, role)
        if k not in role_latest_iter or n > role_latest_iter[k]:
            role_latest_iter[k] = n
    warn_rows = [
        (stage, n, role, w)
        for stage, n, role, e in rows
        if role_latest_iter[(stage, role)] == n
        for w in e.get("warnings", [])
    ]
    if not warn_rows:
        md.append("- None.")
    else:
        for stage, n, role, wn in warn_rows:
            text = wn[2:].strip() if wn.startswith("- ") else wn
            md.append(f"- {text} ({stage} iter {n}, {role})")

    result = {
        "ok": True,
        "stage": stage_filter,
        "entries": [
            {
                "stage": stage,
                "iteration": n,
                "role": role,
                "verdict": e.get("verdict"),
                "file": e.get("file"),
                "blockers_count": len(e.get("blockers", [])),
                "warnings_count": len(e.get("warnings", [])),
                "inherited_from": e.get("inherited_from"),
            }
            for stage, n, role, e in rows
        ],
        "markdown": "\n".join(md),
    }
    print(json.dumps(result, indent=2))
    return 0


def _frontmatter_fields(text: str) -> dict[str, str]:
    m = re.match(r"^---\n(.*?)\n---\n", text, re.DOTALL)
    fields: dict[str, str] = {}
    if not m:
        return fields
    for line in m.group(1).splitlines():
        if ":" in line and not line.strip().startswith("#"):
            k, _, v = line.partition(":")
            fields[k.strip()] = v.strip()
    return fields


def _clean_fm_value(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip().strip('"').strip("'")
    if value.lower() in {"null", "none", "~", ""}:
        return None
    return value


def _to_int_or_none(value: str | None) -> int | None:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def _find_latest_plan(repo_root: Path) -> Path | None:
    candidates: list[Path] = []
    specs_root = repo_root / "specs"
    if specs_root.is_dir():
        candidates.extend(specs_root.glob("**/refines/*/plan.md"))
    hidden_root = repo_root / ".specify" / "refines"
    if hidden_root.is_dir():
        candidates.extend(hidden_root.glob("*/plan.md"))
    if not candidates:
        return None

    def sort_key(p: Path) -> tuple[str, float]:
        created = ""
        try:
            created = _frontmatter_fields(
                p.read_text(encoding="utf-8", errors="replace")[:4000]
            ).get("created_at", "")
        except OSError:
            created = ""
        created = _clean_fm_value(created) or ""
        if not created:
            created = datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            )
        return (created, p.stat().st_mtime)

    return max(candidates, key=sort_key)


def cmd_resume_info(args: argparse.Namespace) -> int:
    repo_root = Path(args.repo_root).resolve()
    if args.plan:
        plan_path = Path(args.plan)
    else:
        found = _find_latest_plan(repo_root)
        if found is None:
            print(
                json.dumps(
                    {"ok": False, "error": "No refine plan.md found under specs/**/refines/ or .specify/refines/."}
                )
            )
            return 1
        plan_path = found

    if not plan_path.is_file():
        print(json.dumps({"ok": False, "error": f"Plan file not found: {plan_path}"}))
        return 1

    text = plan_path.read_text(encoding="utf-8")
    fm = _frontmatter_fields(text)
    status = _clean_fm_value(fm.get("status"))

    unchecked: list[dict[str, Any]] = []
    for idx, line in enumerate(text.splitlines(), start=1):
        s = line.strip()
        if re.match(r"^-\s*\[\s\]\s+", s):
            tm = TASK_ID_RE.search(s)
            unchecked.append(
                {
                    "line": idx,
                    "task_id": (tm.group(1) or tm.group(2)) if tm else None,
                    "item": s,
                }
            )

    print(
        json.dumps(
            {
                "ok": True,
                "plan_path": str(plan_path),
                "status": status,
                "next_state": STATUS_NEXT_STATE.get(status) if status else None,
                "feature_dir": _clean_fm_value(fm.get("feature_dir")),
                "profile": _clean_fm_value(fm.get("profile")),
                "plan_review_iter": _to_int_or_none(fm.get("plan_review_iter")),
                "impl_review_iter": _to_int_or_none(fm.get("impl_review_iter")),
                "approved_by": _clean_fm_value(fm.get("approved_by")),
                "unchecked_tasks": unchecked,
            },
            indent=2,
        )
    )
    return 0


def cmd_snapshot(args: argparse.Namespace) -> int:
    repo_root = Path(args.repo_root).resolve()
    tmp_dir = Path(args.tmp_dir)
    if not tmp_dir.is_absolute():
        tmp_dir = repo_root / tmp_dir
    rollback_dir = tmp_dir / "rollback"
    rollback_dir.mkdir(parents=True, exist_ok=True)

    files_out: dict[str, dict[str, Any]] = {}
    for rel in args.files:
        rel_posix = Path(rel).as_posix()
        src = repo_root / rel_posix
        if src.is_dir():
            print(json.dumps({"ok": False, "error": f"Snapshot expects files, got directory: {rel_posix}"}))
            return 1
        existed = src.is_file()
        files_out[rel_posix] = {"existed": existed}
        if existed:
            dest = rollback_dir / rel_posix
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dest)

    manifest = {
        "created_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "files": files_out,
    }
    manifest_path = tmp_dir / "rollback-manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(
        json.dumps(
            {
                "ok": True,
                "tmp_dir": tmp_dir.as_posix(),
                "manifest": manifest_path.as_posix(),
                "file_count": len(files_out),
            },
            indent=2,
        )
    )
    return 0


def cmd_rollback(args: argparse.Namespace) -> int:
    repo_root = Path(args.repo_root).resolve()
    tmp_dir = Path(args.tmp_dir)
    if not tmp_dir.is_absolute():
        tmp_dir = repo_root / tmp_dir

    manifest_path = tmp_dir / "rollback-manifest.json"
    if not manifest_path.is_file():
        print(json.dumps({"ok": False, "error": f"Missing rollback manifest: {manifest_path}"}))
        return 1
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    rollback_dir = tmp_dir / "rollback"
    restored: list[str] = []
    removed: list[str] = []
    errors: list[str] = []
    for rel, info in manifest.get("files", {}).items():
        dest = repo_root / rel
        if info.get("existed"):
            src = rollback_dir / rel
            if src.is_file():
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dest)
                restored.append(rel)
            else:
                errors.append(f"Missing snapshot copy for '{rel}'.")
        else:
            if dest.exists():
                dest.unlink()
                removed.append(rel)

    ok = not errors
    print(json.dumps({"ok": ok, "restored": restored, "removed": removed, "errors": errors}, indent=2))
    return 0 if ok else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Workspace manager for speckit.refine.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_init = sub.add_parser("init")
    p_init.add_argument("--repo-root", default=".")
    p_init.add_argument("--template", required=True)
    p_init.add_argument("--slug", required=True)
    p_init.add_argument("--feature-dir", required=True)
    p_init.add_argument("--profile", default="standard")
    p_init.add_argument(
        "--artifacts-location", choices=["specs-feature", "specify-hidden"], default="specs-feature"
    )
    p_init.add_argument("--strictness", choices=["pragmatic", "balanced", "strict"], default="balanced")
    p_init.add_argument("--ux-review", choices=["auto", "always", "never"], default="auto")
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

    p_validate_review = sub.add_parser("validate-review")
    p_validate_review.add_argument("--file", required=True)
    p_validate_review.set_defaults(func=cmd_validate_review)

    p_summary = sub.add_parser("summarize-reviews")
    p_summary.add_argument("--reviews-dir", required=True)
    p_summary.add_argument("--stage", choices=["plan", "impl", "all"], default="all")
    p_summary.set_defaults(func=cmd_summarize_reviews)

    p_resume = sub.add_parser("resume-info")
    p_resume.add_argument("--repo-root", default=".")
    p_resume.add_argument("--plan")
    p_resume.set_defaults(func=cmd_resume_info)

    p_snapshot = sub.add_parser("snapshot")
    p_snapshot.add_argument("--repo-root", default=".")
    p_snapshot.add_argument("--tmp-dir", required=True)
    p_snapshot.add_argument("--files", nargs="+", required=True)
    p_snapshot.set_defaults(func=cmd_snapshot)

    p_rollback = sub.add_parser("rollback")
    p_rollback.add_argument("--repo-root", default=".")
    p_rollback.add_argument("--tmp-dir", required=True)
    p_rollback.set_defaults(func=cmd_rollback)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())


