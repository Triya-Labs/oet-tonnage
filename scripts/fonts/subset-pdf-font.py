#!/usr/bin/env python3
"""Subset Inter TTFs for PDF reports (docs/DECISIONS.md ADR-0004).

Input: the static Inter 4.001 TTFs from the npm package @expo-google-fonts/inter@0.4.2
(400Regular/Inter_400Regular.ttf, 700Bold/Inter_700Bold.ttf; OFL-1.1). Their SHA-256 are checked so the
committed subsets are reproducible:

    npm pack @expo-google-fonts/inter@0.4.2 && tar xzf expo-google-fonts-inter-0.4.2.tgz
    pip install fonttools
    python3 -I scripts/fonts/subset-pdf-font.py package apps/web/src/reports/pdf/fonts

Glyphs kept: Basic Latin, Latin-1, Latin Extended-A, Greek (ρ, Δ, Σ), general punctuation, super/subscripts,
currency, letterlike symbols, arrows (→ ⇒), math operators (× ≤ ≥ √), geometric shapes. Layout tables and
hinting are dropped: jsPDF lays out glyph by glyph and subsets again per document.
"""
import hashlib
import sys
from pathlib import Path

from fontTools import subset

SOURCES = {
    "Inter-Regular.ttf": (
        "400Regular/Inter_400Regular.ttf",
        "a414b48aa577ef2c62ebb135341ddeef33ee26a4f5dc9f787f93c1aab08ebb50",
    ),
    "Inter-Bold.ttf": (
        "700Bold/Inter_700Bold.ttf",
        "fbe825cbfc749317f57a1433d3905aa9d3f388732fd29b8e8a36f34845e3bc3e",
    ),
}
UNICODES = (
    "U+0020-007E,U+00A0-017F,U+0370-03FF,U+2000-206F,U+2070-209F,U+20A0-20CF,"
    "U+2100-214F,U+2190-21FF,U+2200-22FF,U+25A0-25FF"
)


def main(src_dir: str, out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    for name, (rel, sha) in SOURCES.items():
        src = Path(src_dir) / rel
        digest = hashlib.sha256(src.read_bytes()).hexdigest()
        if digest != sha:
            sys.exit(f"{src}: sha256 {digest} does not match {sha}")
        subset.main(
            [
                str(src),
                f"--unicodes={UNICODES}",
                "--layout-features=",
                "--no-hinting",
                "--desubroutinize",
                "--name-IDs=*",
                f"--output-file={out / name}",
            ]
        )
        print(f"{name}: {(out / name).stat().st_size} bytes, sha256 {hashlib.sha256((out / name).read_bytes()).hexdigest()}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: subset-pdf-font.py <unpacked npm package dir> <output dir>")
    main(sys.argv[1], sys.argv[2])
