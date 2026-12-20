#!/usr/bin/env python3
"""Render docs/report.md to styled HTML and print it to PDF with a headless
Chromium browser (Chrome or Edge).

    uv run --with markdown --with pypdf python scripts/build-docs-pdf.py

Outputs:
    docs/report.pdf     the report

Set CHROME_PATH to use a specific browser binary.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import markdown
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"

BASE_CSS = """
@page { size: A4; margin: 15mm 14mm; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif;
       font-size: 10.1pt; line-height: 1.44; color: #16191d; margin: 0; }
h1 { font-size: 19pt; line-height: 1.2; margin: 0 0 4pt; letter-spacing: -0.01em; }
h2 { font-size: 13.5pt; margin: 15pt 0 6pt; padding-bottom: 3pt; border-bottom: 1px solid #d5dae1;
     break-after: avoid; }
h3 { font-size: 11.1pt; margin: 11pt 0 4pt; break-after: avoid; }
p { margin: 0 0 6pt; }
ul, ol { margin: 0 0 6pt; padding-left: 16pt; }
li { margin: 0 0 2.5pt; }
a { color: #0b57d0; text-decoration: none; }
code { font-family: Consolas, "SFMono-Regular", Menlo, monospace; font-size: 8.8pt;
       background: #f1f3f6; padding: 0.5pt 2.5pt; border-radius: 2px; }
pre { font-family: Consolas, "SFMono-Regular", Menlo, monospace; font-size: 8.3pt; line-height: 1.35;
      background: #f6f8fa; border: 1px solid #e1e5ea; border-radius: 3px; padding: 6pt 8pt;
      white-space: pre-wrap; word-break: break-word; margin: 0 0 8pt; break-inside: avoid; }
pre code { background: none; padding: 0; font-size: inherit; }
table { width: 100%; border-collapse: collapse; margin: 4pt 0 10pt; font-size: 8.5pt; }
th, td { border: 1px solid #d5dae1; padding: 2.6pt 4pt; vertical-align: top; text-align: left; }
th { background: #f1f3f6; font-weight: 600; }
tr { break-inside: avoid; }
img { display: block; max-width: 100%; height: auto; margin: 4pt 0 4pt; border: 1px solid #d5dae1;
      border-radius: 3px; }
blockquote { margin: 6pt 0 8pt; padding: 4pt 8pt; border-left: 3px solid #0b57d0; background: #f5f8ff; }
blockquote p { margin: 0; }
hr { border: 0; border-top: 1px solid #d5dae1; margin: 12pt 0; }
strong { font-weight: 600; }
em { color: #3b4652; }
"""


def find_browser() -> str:
    env = os.environ.get("CHROME_PATH")
    candidates = [env] if env else []
    if sys.platform == "win32":
        for base in (os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
                     os.environ.get("PROGRAMFILES", r"C:\Program Files"),
                     os.environ.get("LOCALAPPDATA", "")):
            candidates += [
                os.path.join(base, "Microsoft", "Edge", "Application", "msedge.exe"),
                os.path.join(base, "Google", "Chrome", "Application", "chrome.exe"),
            ]
    elif sys.platform == "darwin":
        candidates += [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
    else:
        for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
            found = shutil.which(name)
            if found:
                candidates.append(found)
    for c in candidates:
        if c and Path(c).exists():
            return c
    raise SystemExit("no Chromium browser found; set CHROME_PATH")


def render(md_name: str, pdf_name: str, browser: str) -> int:
    source = DOCS / md_name
    html_body = markdown.markdown(
        source.read_text(encoding="utf-8"),
        extensions=["tables", "fenced_code", "sane_lists", "attr_list"],
    )
    html = (
        "<!doctype html><html><head><meta charset='utf-8'>"
        f"<title>{source.stem}</title><style>{BASE_CSS}</style></head>"
        f"<body>{html_body}</body></html>"
    )
    html_path = DOCS / (source.stem + ".html")
    html_path.write_text(html, encoding="utf-8")

    pdf_path = DOCS / pdf_name
    with tempfile.TemporaryDirectory() as profile:
        subprocess.run(
            [
                browser,
                "--headless=new",
                "--disable-gpu",
                "--no-first-run",
                "--no-pdf-header-footer",
                f"--user-data-dir={profile}",
                f"--print-to-pdf={pdf_path}",
                html_path.as_uri(),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=120,
        )
    pages = len(PdfReader(str(pdf_path)).pages)
    html_path.unlink()
    return pages


def main() -> None:
    browser = find_browser()
    pages = render("report.md", "report.pdf", browser)
    size_kb = (DOCS / "report.pdf").stat().st_size / 1024
    print(f"report: docs/report.pdf  {pages} page(s), {size_kb:.0f} KB")


if __name__ == "__main__":
    main()
