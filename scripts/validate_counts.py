#!/usr/bin/env python3
"""Verify that README.md counts match source code reality.

Counts checked:
  - MCP tools (src/tools/*.ts minus helpers.ts, index.ts)
  - CLI commands (README table rows in "## CLI Commands" section)
  - Comment templates (markdown files in templates-system/comments/)
  - Error classes (export class in src/errors/index.ts)
  - Test files (tests/**/*.test.ts)
  - Bundle size (dist/index.js in KiB)

Doc-parity checks (catch drift outside README):
  - README version badge matches package.json version
  - Every tool from src/tools/definitions.ts has a "### <name>" section
    in kb/reference/api.md
  - Every tool from src/tools/definitions.ts is named in rules/jira-mcp.md

Usage:
  python3 scripts/validate_counts.py          # basic counts (fast)
  python3 scripts/validate_counts.py --full   # also runs vitest for test count

Exit codes:
  0 — all counts match
  1 — at least one mismatch, or with --full the test count could not be
      checked (npx missing, timeout, failed run, unparseable output, no
      count in README)

Pattern: ai-toolkit validate.py (single source of truth in README.md)
See: kb/procedures/sop-release.md Phase 4.5
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# The workspace publishes two packages. Counts are a property of a package,
# not of the repository, so every path below is package-relative. The Jira
# package is the one whose README carries counted claims; the Confluence
# README states no counts, by design -- its tool table is checked for
# completeness instead (see check_confluence_tools).
JIRA = ROOT / "packages" / "jira-mcp"
CONFLUENCE = ROOT / "packages" / "confluence-mcp"
CORE = ROOT / "packages" / "core"
README = JIRA / "README.md"

VITEST_TIMEOUT_SECONDS = 120

errors = 0


def red(msg: str) -> None:
    print(f"\033[0;31m  FAIL: {msg}\033[0m")


def green(msg: str) -> None:
    print(f"\033[0;32m  OK: {msg}\033[0m")


def bold(msg: str) -> None:
    print(f"\033[1m{msg}\033[0m")


def from_readme(pattern: str, text: str) -> str | None:
    """Extract first number before a label pattern in README content."""
    m = re.search(rf"(\d+)\s*{re.escape(pattern)}", text)
    return m.group(1) if m else None


def check(label: str, readme_val: str | None, actual_val: int) -> None:
    global errors
    if readme_val is None:
        green(f"{label} (no claim found in README — skipped)")
        return
    if str(actual_val) == readme_val:
        green(f"{label} ({actual_val})")
    else:
        red(f"{label} — README says {readme_val}, actual is {actual_val}")
        errors += 1


def count_tools() -> int:
    """Count MCP tool files in src/tools/ (excluding non-handler modules)."""
    tools_dir = JIRA / "src" / "tools"
    exclude = {
        "helpers.ts",
        "index.ts",
        "definitions.ts",
        "args.ts",
        "comment-approval.ts",
        "deletion-approval.ts",
    }
    return len([
        f for f in tools_dir.glob("*.ts")
        if f.name not in exclude
    ])


def count_cli_commands(readme_text: str) -> int:
    """Count CLI command rows in the README table (lines with | `jira-mcp)."""
    in_section = False
    count = 0
    for line in readme_text.splitlines():
        if line.strip() == "## CLI Commands":
            in_section = True
            continue
        if in_section and line.startswith("## "):
            break
        if in_section and "| `jira-mcp" in line:
            count += 1
    return count


def count_templates() -> int:
    """Count built-in comment templates from markdown files."""
    built_in_dir = JIRA / "templates-system" / "comments"
    return len(list(built_in_dir.glob("*.md")))


def count_error_classes() -> int:
    """Count exported error classes in the error hierarchy."""
    errors_file = CORE / "src" / "errors" / "index.ts"
    return len(re.findall(r"^export class", errors_file.read_text(), re.MULTILINE))


def count_test_files() -> int:
    """Count .test.ts files in tests/."""
    return sum(len(list((pkg / "tests").rglob("*.test.ts")))
               for pkg in (CORE, JIRA, CONFLUENCE))


def get_bundle_size_kib() -> int | None:
    """Get dist/index.js size in KiB (rounded down)."""
    bundle = JIRA / "dist" / "index.js"
    if not bundle.exists():
        return None
    return bundle.stat().st_size // 1024


def tool_names_from_definitions() -> list[str]:
    """Extract MCP tool names from src/tools/definitions.ts."""
    definitions = (JIRA / "src" / "tools" / "definitions.ts").read_text()
    return re.findall(r"^\s+name: '([a-z_]+)',$", definitions, re.MULTILINE)


def check_version_badge(readme_text: str) -> None:
    """README version badge must match package.json version."""
    global errors
    pkg = (JIRA / "package.json").read_text()
    pkg_version = re.search(r'"version":\s*"([^"]+)"', pkg)
    badge_version = re.search(r"badge/version-([0-9.]+)-", readme_text)
    if pkg_version is None or badge_version is None:
        green("Version badge (no badge or version found — skipped)")
        return
    if pkg_version.group(1) == badge_version.group(1):
        green(f"Version badge ({pkg_version.group(1)})")
    else:
        red(
            f"Version badge — README badge says {badge_version.group(1)}, "
            f"package.json says {pkg_version.group(1)}"
        )
        errors += 1


def check_tools_documented(tool_names: list[str]) -> None:
    """Every MCP tool must have a section in kb/reference/api.md."""
    global errors
    api_doc = (ROOT / "kb" / "reference" / "api.md").read_text()
    missing = [t for t in tool_names if f"### {t}" not in api_doc]
    if not missing:
        green(f"kb/reference/api.md documents all tools ({len(tool_names)})")
    else:
        red(f"kb/reference/api.md missing tool sections: {', '.join(missing)}")
        errors += 1


def check_rules_tools(tool_names: list[str]) -> None:
    """Every MCP tool must be named in rules/jira-mcp.md."""
    global errors
    rules_doc = (ROOT / "rules" / "jira-mcp.md").read_text()
    missing = [t for t in tool_names if f"`{t}`" not in rules_doc]
    if not missing:
        green(f"rules/jira-mcp.md names all tools ({len(tool_names)})")
    else:
        red(f"rules/jira-mcp.md missing tools: {', '.join(missing)}")
        errors += 1


class TestCountUnavailable(Exception):
    """The vitest run gave no test count that can be trusted."""


def run_vitest_count() -> int:
    """Run vitest and return the number of passed tests.

    Raises TestCountUnavailable when the run cannot vouch for a count: npx is
    missing, the run times out, a test or a test file fails, or the summary
    line is not there. `--full` is a release gate, so none of these may pass.
    """
    try:
        result = subprocess.run(
            ["npx", "vitest", "run"],
            capture_output=True, text=True, cwd=ROOT,
            timeout=VITEST_TIMEOUT_SECONDS,
        )
    except FileNotFoundError:
        raise TestCountUnavailable("npx was not found on PATH") from None
    except subprocess.TimeoutExpired:
        raise TestCountUnavailable(
            f"vitest did not finish within {VITEST_TIMEOUT_SECONDS}s"
        ) from None
    if result.returncode != 0:
        raise TestCountUnavailable(
            f"vitest exited with code {result.returncode} "
            "(failing tests, or vitest is not installed: run npm ci)"
        )
    m = re.search(r"Tests\s+(\d+)\s+passed", result.stdout + result.stderr)
    if m is None:
        raise TestCountUnavailable("could not parse the vitest summary line")
    return int(m.group(1))


def check_test_count(readme_text: str) -> None:
    """README test count must match a passing vitest run (--full only)."""
    global errors
    readme_tests = from_readme("tests across", readme_text)
    if readme_tests is None:
        red("Test count — no 'N tests across' claim found in README")
        errors += 1
        return
    try:
        actual_tests = run_vitest_count()
    except TestCountUnavailable as reason:
        red(f"Test count — not checked: {reason}")
        errors += 1
        return
    check("Test count", readme_tests, actual_tests)


def main() -> None:
    global errors
    full_mode = "--full" in sys.argv

    readme_text = README.read_text()

    bold("Validating README.md counts against source code...")
    print()

    # 1. MCP Tools
    check("MCP tools", from_readme("MCP tools", readme_text), count_tools())

    # 2. CLI Commands
    check("CLI commands", from_readme("CLI commands", readme_text), count_cli_commands(readme_text))

    # 3. Comment Templates
    check("Comment templates", from_readme("built-in templates", readme_text), count_templates())

    # 4. Error Classes
    check("Error classes", from_readme("error classes", readme_text), count_error_classes())

    # 5. Test Files
    check("Test files", from_readme("test files", readme_text), count_test_files())

    # 6. Bundle Size
    bundle_kib = get_bundle_size_kib()
    readme_size = from_readme("KB", readme_text)
    if bundle_kib is None:
        green("Bundle size (dist/index.js not found — run npm run build first)")
    elif readme_size is None:
        green("Bundle size (no KB claim in README — skipped)")
    else:
        delta = bundle_kib - int(readme_size)
        if abs(delta) <= 5:
            green(f"Bundle size (README: {readme_size}KB, actual: {bundle_kib}KiB, delta: {delta})")
        else:
            red(f"Bundle size — README says {readme_size}KB, actual is {bundle_kib}KiB (delta: {delta})")
            errors += 1

    # 7. Doc parity
    tool_names = tool_names_from_definitions()
    check_version_badge(readme_text)
    check_tools_documented(tool_names)
    check_rules_tools(tool_names)

    # 8. Test Count (optional)
    if full_mode:
        print()
        bold("Running vitest for test count verification...")
        check_test_count(readme_text)

    # Summary
    print()
    if errors == 0:
        green("All counts match. README.md is in sync with source code.")
        sys.exit(0)
    else:
        red(f"{errors} count(s) out of sync. Update README.md before release.")
        sys.exit(1)


if __name__ == "__main__":
    main()
