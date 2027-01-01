#!/usr/bin/env python3
"""Fail if a relative Markdown link in the docs does not resolve to a file."""

from __future__ import annotations

import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")
SKIP_PREFIXES = ("http://", "https://", "mailto:")

FILES = [
    ROOT / "README.md",
    ROOT / "CONTRIBUTING.md",
    ROOT / "SECURITY.md",
    ROOT / "llms.txt",
    ROOT / "llms-full.txt",
    ROOT / "packages" / "vscode" / "README.md",
    ROOT / "packages" / "cli" / "README.md",
    *sorted((ROOT / "docs").rglob("*.md")),
]


def targets(path: Path) -> list[str]:
    text = path.read_text(encoding="utf-8")
    found = []
    for match in LINK.finditer(text):
        href = match.group(1).strip()
        if href.startswith("<") and href.endswith(">"):
            href = href[1:-1]
        found.append(href)
    return found


def resolve(source: Path, href: str) -> Path | None:
    if href.startswith(SKIP_PREFIXES) or href.startswith("#"):
        return None
    clean = unquote(href.split("#", 1)[0].split("?", 1)[0])
    if not clean:
        return None
    if clean.startswith("/"):
        return ROOT / clean.lstrip("/")
    return (source.parent / clean).resolve()


def main() -> int:
    missing: list[str] = []
    checked = 0
    for source in FILES:
        if not source.exists():
            missing.append(f"missing source file {source.relative_to(ROOT)}")
            continue
        for href in targets(source):
            target = resolve(source, href)
            if target is None:
                continue
            checked += 1
            if not target.exists():
                missing.append(f"{source.relative_to(ROOT)} -> {href}")
    if missing:
        print("Broken relative links:")
        for item in missing:
            print(f" - {item}")
        return 1
    print(f"Checked {checked} relative links in {len(FILES)} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
