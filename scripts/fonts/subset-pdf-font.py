#!/usr/bin/env python3
"""Subset IBM Plex TTFs for the PDF reports (docs/DECISIONS.md ADR-0102, replacing the Inter subset of ADR-0004).

Input: the static IBM Plex 6.x TTFs from the npm packages @expo-google-fonts/ibm-plex-sans@0.4.1 and
@expo-google-fonts/ibm-plex-mono@0.4.1 (400Regular and 600SemiBold; OFL-1.1). Source URLs and SHA-256 are in
scripts/fonts/SOURCE.md; the script checks every input hash so the committed subsets are reproducible:

    npm pack @expo-google-fonts/ibm-plex-sans@0.4.1 @expo-google-fonts/ibm-plex-mono@0.4.1
    mkdir plex && for f in expo-google-fonts-ibm-plex-*.tgz; do mkdir plex/${f%.tgz}; tar xzf $f -C plex/${f%.tgz}; done
    pip install fonttools
    python3 -I scripts/fonts/subset-pdf-font.py plex apps/web/src/reports/pdf/fonts

Glyphs kept: Basic Latin, Latin-1, Latin Extended-A, Greek (Plex Sans only: rho, Delta, Sigma; Plex Mono has no
Greek, so the report falls back to Plex Sans for such strings), general punctuation, super/subscripts, currency,
letterlike symbols, arrows, math operators, geometric shapes. Layout tables and hinting are dropped: jsPDF lays
out glyph by glyph and subsets again per document.
"""
import hashlib
import sys
from pathlib import Path

from fontTools import subset

PKG = "expo-google-fonts-ibm-plex-{}-0.4.1/package/{}/IBMPlex{}_{}.ttf"
SOURCES = {
    "PlexSans-Regular.ttf": (
        PKG.format("sans", "400Regular", "Sans", "400Regular"),
        "8685116dfbcfa639621631c4af0ad62e52ddeb9979acbec0007ccef2e4801a27",
    ),
    "PlexSans-SemiBold.ttf": (
        PKG.format("sans", "600SemiBold", "Sans", "600SemiBold"),
        "659f916ce1922bd4fecac7cd5f26018817a2946327a5dd00169c8bab14ae2c58",
    ),
    "PlexMono-Regular.ttf": (
        PKG.format("mono", "400Regular", "Mono", "400Regular"),
        "ab08018ccd276b79fb2c636bb95b9c543598f9d50505fe92506fcb4dae7810cd",
    ),
    "PlexMono-SemiBold.ttf": (
        PKG.format("mono", "600SemiBold", "Mono", "600SemiBold"),
        "b1a936f96266fbe036b112f659155f7c32222af44a9a20f3bb011f51050669d5",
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
        sys.exit("usage: subset-pdf-font.py <dir holding the unpacked npm packages> <output dir>")
    main(sys.argv[1], sys.argv[2])
