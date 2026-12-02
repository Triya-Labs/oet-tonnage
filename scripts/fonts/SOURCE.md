# PDF report fonts: sources

The report fonts in `apps/web/src/reports/pdf/fonts/` (IBM Plex Sans and IBM Plex Mono, SIL OFL 1.1, ADR-0102)
are subsets made by `subset-pdf-font.py` from the static TTFs of two npm packages. The script checks the SHA-256 of
each input TTF below before subsetting.

| Package | Tarball URL | Tarball SHA-256 |
| --- | --- | --- |
| `@expo-google-fonts/ibm-plex-sans@0.4.1` | https://registry.npmjs.org/@expo-google-fonts/ibm-plex-sans/-/ibm-plex-sans-0.4.1.tgz | `8b0e86cb17fbcf46a1b3ee9fcf339ebb552938cc5b753eb28671725aa3f66671` |
| `@expo-google-fonts/ibm-plex-mono@0.4.1` | https://registry.npmjs.org/@expo-google-fonts/ibm-plex-mono/-/ibm-plex-mono-0.4.1.tgz | `6cfa21777fb37b07a2225fef573f92aefc9a3a8dcc784b5747bb1fef60cb13ee` |

| Input TTF (inside the package) | SHA-256 |
| --- | --- |
| `400Regular/IBMPlexSans_400Regular.ttf` | `8685116dfbcfa639621631c4af0ad62e52ddeb9979acbec0007ccef2e4801a27` |
| `600SemiBold/IBMPlexSans_600SemiBold.ttf` | `659f916ce1922bd4fecac7cd5f26018817a2946327a5dd00169c8bab14ae2c58` |
| `400Regular/IBMPlexMono_400Regular.ttf` | `ab08018ccd276b79fb2c636bb95b9c543598f9d50505fe92506fcb4dae7810cd` |
| `600SemiBold/IBMPlexMono_600SemiBold.ttf` | `b1a936f96266fbe036b112f659155f7c32222af44a9a20f3bb011f51050669d5` |

Upstream: https://github.com/IBM/plex (OFL-1.1; the licence text is `apps/web/src/reports/pdf/fonts/OFL.txt`).

| Output | Bytes | SHA-256 |
| --- | --- | --- |
| `PlexSans-Regular.ttf` | 38028 | `0f8d72e37f2b6a59f0af59e2d304121356841b1515fadaea325c86816988144c` |
| `PlexSans-SemiBold.ttf` | 37996 | `0a57f6c5d897d8d0e7d5662c29636bb305c8037ada02d18a0f26aba77817053d` |
| `PlexMono-Regular.ttf` | 33200 | `c497822dd9bef5fc87524daeb91c2f65d4c9392d691cecd25b2829850702aadf` |
| `PlexMono-SemiBold.ttf` | 32956 | `b56d1c408caf143f9123a82a8a93503031d3cfe74913d74638df03a06cb944da` |

Plex Mono has no Greek glyphs; the PDF writer sets any string containing them (ρ, Δ…) in Plex Sans.
