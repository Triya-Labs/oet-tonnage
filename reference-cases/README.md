# Reference cases

Hand-checked worked examples run by CI through `tonnage-cli ref`. Layout and required set: `docs/TESTING.md` §2.

```
reference-cases/
  <slug>/case.json        complete ProjectDoc with one equipment
  <slug>/expected.json    { "fabricationKg": …, "emptyKg": …, "operatingKg": …, "shopHydroKg": …, "siteHydroKg": …, "tolerancePct": 0.5, "bundleKg"?: …, "cgMm"?: … }
  <slug>/README.md        the hand calculation, line by line, or the citation
  community/<slug>/…      contributed real items (looser tolerance)
  fixtures/schema/vN/…    archived documents for migration tests
```
