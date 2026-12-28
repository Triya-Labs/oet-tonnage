# Tonnage — Kernel specification (`@oet/tonnage-core`)

Status: v0.1. Everything in this file must be covered by unit tests in `packages/core/test/`. Formulas below are the contract; if an implementer finds a formula wrong, fix it here first (with a reference), then in code.

## 1. Primitive formulas (finished weight)

All dimensions in mm; convert to m before multiplying by density (kg/m³). `ρ` from the resolved material. `t` = nominal thickness.

| Kind | Params | Area / length | Finished mass |
| --- | --- | --- | --- |
| `plate-rect` | w, h, t | A = w·h | A·t·ρ |
| `plate-circle` | d, t, cut? | A = π/4·d²; with a segment of height `cut` taken off (s = R − cut): A = πR² − (R²·acos(s/R) − s·√(R² − s²)) | A·t·ρ |
| `plate-polygon` | points[] (closed), t | A by shoelace | A·t·ρ |
| `annulus` | od, id, t, sweepDeg? (0–360, default 360) | A = π/4·(od²−id²)·sweep/360 | A·t·ρ |
| `cylinder` | d (or r, the radius; d wins), basis(ID/OD, default ID), L, t, sweepDeg? | Dm = d ± t; A = π·Dm·L·sweep/360 | A·t·ρ |
| `cone` | d1, d2, h (or halfAngle °, 0 < α < 90; h wins if both), t, basis (default ID) | slant s = √(h² + ((d1−d2)/2)²), h = \|d1−d2\|/2 / tan α; Dm = (d1+d2)/2 ± t; A = π·Dm·s | A·t·ρ |
| `sphere-zone` | R (mean radius), d_top, d_bot (or z_top, z_bot), t | chords on one hemisphere: h = \|√(R²−(d_top/2)²) − √(R²−(d_bot/2)²)\|; across the equator give signed heights from the centre, h = \|z_top − z_bot\|; A = 2πRh (cap: d_top = 0) | A·t·ρ |
| `torus` (coil) | Dm (mean coil dia), pitch p, turns n (or height H → n = H/p), then kgPerM, or od + wall, or nps + schedule (pipe row); halfPipe 0/1 | L = n·√((π·Dm)² + p²); a bend: bendR (centreline radius) and angleDeg in place of Dm, p, n, L = π·bendR·angle/180 | L·kgPerM (half-pipe: 0.5 × full pipe kg/m from od/wall or the row, welds ignored) |
| `revolve` | profile [(r,z)…] (r ≥ 0), sweepDeg (default 360), t? | Pappus: A = (sweep/360)·2π·Σ(r̄ᵢ·ℓᵢ) over the open polyline; without t the profile is a closed polygon and V = (sweep/360)·2π·\|Σ(rᵢ+rᵢ₊₁)(rᵢzᵢ₊₁−rᵢ₊₁zᵢ)\|/6 | A·t·ρ, or V·ρ (solid) |
| `extrude` | profile points (closed), L, t? | A = shoelace area; if `t` given: perimeter·L·t (thin-wall) else solid A·L | ·ρ |
| `pipe` | nps, schedule, L | OD, wall from dataset; kg/m computed | L·kgPerM |
| `tube` | od, wall, L | kg/m computed | L·kgPerM |
| `section` | designation (or kgPerM), L | kg/m from dataset, or as given | L·kgPerM |
| `bar` | shape round (d), flat (w, t), square (w), tee (w, h, t), box (w, h, t); L, or Dm for a ring of that centreline diameter | section area a: π/4·d²; w·t; w²; (w + h − t)·t; 2t·(w + h − 2t). Ring: L = π·Dm | a·L·ρ |
| `head` | type (`head-ellip`, `head-hemi`, `head-tori`, `head-flat`), d, basis, t, sf?, Rc?, rk? | §2.1, dish and straight flange | V·ρ; ordered from the blank, §2.1 |
| `helicoid` (spiral blade) | od, id, pitch p, turns n, t | c = p/2π, F(r) = r·√(r² + c²) + c²·asinh(r/c); A = n·π·(F(od/2) − F(id/2)) | A·t·ρ |
| `fixed` | kg | — | kg |
| `area` | areaM2, kgPerM2 | — | A·rate |
| `volume` | volumeM3, kgPerM3 | — | V·rate |
| `volume` (solid, ADR-0022) | volumeM3 (material volume), no kgPerM3; areaM2? (reported only), orderedVolumeM3? | — | V·ρ; ordered Vₒ·ρ |

Mass of a primitive = formula × qty (qty may be negative). A line item's finished mass = Σ primitives, floored at 0 with a diagnostic if negative. A primitive's `note`, when set, leads its basis (`davit: fixed 30 kg`).

A solid `volume` (no `kgPerM3`) is a body whose material volume is computed outside the primitive formulas, today a dished head from §2.1: it is a density kind (material form default `forging`, the head builder asks for `plate`), reports `solidVolumeM3` = V and `areaM2` when given, and `orderedVolumeM3` gives `orderedKg` = Vₒ·ρ × qty (the head blank).

Pipe/tube kg/m = π·ρ·(OD − t)·t·10⁻⁶ with OD, t in mm and ρ in kg/m³. At ρ = 7850 this is ASME B36.10M's plain-end mass 0.0246615·(OD − t)·t (formerly written here rounded as 0.02466); other materials scale by ρ/7850 automatically. Dataset rows store OD and wall; mass is computed, never transcribed.

### 1.1 Evaluation contract (`geometry/`, ADR-0013)

- `primitiveGeometry(primitive, ctx)` evaluates one primitive whose params are already numbers: expressions are resolved by `parts/` first, so a string left in a numeric param is an error (`geometry.param-unresolved`). Label params read verbatim: `basis`, `nps`, `schedule`, `designation`, `shape`, `type`.
- The context supplies what params cannot: `densityKgM3` (from `materials/`), `specLabel` for the basis, and resolver callbacks for pipe rows (`nps`, `schedule` → OD, wall, provenance) and section rows (`designation` → kg/m, provenance) from `datasets/`.
- Output: `unitKg` (one) and `finishedKg = unitKg × qty` (signed), plus, where the kind defines them and also × qty, `areaM2` (the area the mass is computed from: plate area, mid-surface area, or the `area` param), `solidVolumeM3` (material volume, density kinds only), `lengthM` (pipe, tube, section, coil, extrusion), `kgPerM`, `provenance` and a basis string (§11).
- Problems are `Diagnostic`s with severity `error`, `sourceId` = primitive id and `path` = `params.<name>` or `qty`: `geometry.param-missing`, `-unresolved`, `-negative`, `-invalid`, `geometry.invalid` (inconsistent values such as id > od, chord > 2R, wall > OD/2, fewer points than the kind needs), `geometry.density-missing`, `geometry.dataset-missing`. Every bad param is reported, not just the first; the primitive then weighs 0. Nothing throws.
- `sumLineMass(lineId, kgs)` is the line rule above: Σ signed primitive masses; |Σ| within 10⁻⁹ of the gross mass counts as 0; a negative line is 0 kg with a `line.negative-mass` warning.
- Ordered weight is not defined for the formula kinds; heads (§2) and tank plates (§7) define their own. A solid `volume` carries it as `orderedVolumeM3` → `orderedKg` (ADR-0022).

### 1.2 Profile checks (`geometry/profile.ts`, ADR-0052)

The point-list kinds (`plate-polygon`, `extrude`, `revolve`) weigh any list they are given: a figure-eight polygon's shoelace area cancels and a revolve line that doubles back is counted twice. `profileIssues(points, { closed, maxCrossings? })` lists what makes such a profile untrustworthy, for the custom part sheet to show next to the outline (no diagnostic is added to the evaluation, so weights and reference cases are unchanged):

- `profile.repeated-point` (`point` i): point i equals point i−1 within 10⁻⁹ mm (a zero-length segment). A closed profile whose last point repeats the first is explicitly closed, not repeated.
- `profile.self-intersecting` (`segments` [i, j], segment i runs from point i to i+1, the closing one n−1 → 0): two non-neighbouring segments cross, touch or overlap; or two neighbouring segments fold back along each other (a 180° turn). At most `maxCrossings` (default 5) are listed.

`closed` is true for `plate-polygon`, `extrude` and a revolve without `t` (solid section); a thin-wall revolve is an open mid-surface line. `segmentsIntersect(p1, p2, q1, q2)` is the closed-segment test it uses (orientation signs with a tolerance scaled to the segment lengths, collinear overlap counts).

## 2. Heads: finished geometry, volume, blank

Let D = inside diameter, t thickness, sf = straight flange, Rc crown radius, rk knuckle radius.

| Head | Inside depth h | Inside surface area (approx., excl. sf) | Inside volume (excl. sf) | Blank diameter (ordered) |
| --- | --- | --- | --- | --- |
| Hemispherical | D/2 | π·D²/2 | π·D³/12 | per forming: petals; blank area = finished area × (1 + thinning%) |
| 2:1 ellipsoidal | D/4 | 1.084·D² (commonly used; exact via ellipsoid formula) | π·D²·h/6 = π·D³/24 | Db ≈ 1.24·D + 2·sf + extra; thinning allowance % (settings, default 10 % for t, i.e. ordered t = t/0.9 rounded up to plate series) |
| Torispherical (Rc=D, rk=0.06D default) | Rc − (Rc − rk)·cos α, sin α = (D/2 − rk)/(Rc − rk) | crown 2π·Rc²·(1 − cos α) + knuckle 2π·rk·((D/2 − rk)·(π/2 − α) + rk·cos α) | crown segment π·z_k²(3Rc − z_k)/3, z_k = Rc(1 − cos α), + knuckle π∫r² dz (closed form) | Db ≈ D + D/42 + 2·sf + (2/3)·rk (the commonly published flanged-and-dished approximation; see §2.1) |
| Flat | 0 | π/4·D² | 0 | D + 2·sf |

Always add straight flange as a cylinder of length sf. Expose `headGeometry({ type, diameter, basis, thickness, straightFlange, crownRadius, knuckleRadius }, options) → { depthMm, dish, straightFlange, areaInsideM2, areaOutsideM2, volumeM3, solidVolumeM3, blankDiameterMm, orderedThicknessMm, … }` (§2.1). Blank/thinning factors are options with defaults; results flagged "approx." in basis.

Partial volume at level y (vertical vessel): integrate volume of revolution of the stack from bottom; heads use exact cap/ellipsoid segment formulas; cylinder is linear. Horizontal vessel: cylinder segment area formula × L plus head partial volumes (ellipsoidal/hemispherical closed forms; torispherical via numerical integration with ≤0.1 % error). Tests must cover: empty, full, half, and a level inside each head type.

### 2.1 Contract (`geometry/heads`, ADR-0020)

- **Input.** `HeadInput` mirrors the head fields of an `Element` (DATA-MODEL §3): `type` (`head-hemi`, `head-ellip`, `head-tori`, `head-flat`), `diameter` with `basis` ID (default) or OD (ID = OD − 2t), `thickness`, `straightFlange` (default 0), and for torispherical heads `crownRadius` (default D) and `knuckleRadius` (default 0.06·D), D being the inside diameter. 2:1 ellipsoidal is the only ellipsoidal ratio (h = D/4).
- **Finished geometry.** The outside surface is the inside surface offset by t along its normal (sphere R + t; torisphere Rc + t, rk + t about the same centres; ellipsoid by the exact offset curve, integrated by Gauss–Legendre). The offset area is quadratic in the offset, A(u) = A₀ + 2·M·u + 2π·u² (Steiner, with ∫K dA = 2π by Gauss–Bonnet for a head meeting the shell tangentially), so the material volume t·(A(0) + 4·A(t/2) + A(t))/6 is exact. `areaMidM2` = A(t/2) is the area the mass is computed from, consistent with `cylinder` (π·Dm·L). Flat head: a plate π/4·D² × t. Results come per `dish` and per `straightFlange` (a cylinder of length sf at the head diameter) and summed. The caller multiplies `solidVolumeM3` by ρ for the finished mass.
- **Blank and ordered thickness.** Db: hemispherical √(4/π·A_mid·(1 + thinning)) over the dish and straight flange mid areas; 2:1 ellipsoidal 1.24·D + 2·sf; torispherical D + D/42 + 2·sf + (2/3)·rk; flat D + 2·sf; each + `extraMm` (default 0). Ordered t = t / (1 − thinning) for dished heads (default thinning 0.10), t for flat heads, then rounded up to `plateSeriesMm`; above the series it stays unrounded with a `geometry.plate-series-exceeded` warning. `blankSolidVolumeM3` = π/4·Db²·t_ordered (ordered mass = × ρ). The factors are `HeadOptions.blank`, defaults `DEFAULT_HEAD_BLANK`; the body builder takes them from the `heads.blank` row of the head type (with dataset overrides, so a project can change them), and without that dataset or row uses the defaults (ADR-0026, §16.6). Published variants of these approximations differ (several write OD, some add t or a fixed trim); the basis string prints the rule used and "approx.".
- **Partial volumes.** `headVolumeFromApexM3(g, z)` (axis vertical, from the apex; a top head filled ζ above its tangent line is `volumeM3 − headVolumeFromApexM3(g, depth − ζ)`), `headHorizontalVolumeM3(g, y)` (axis horizontal, level from the bottom of the inside diameter; torispherical by Gauss–Legendre split where r(z) = |y − D/2| with a square-root substitution, error < 10⁻⁹), `circleSegmentAreaMm2(r, y)`.
- **Vessel compartment.** `vesselCompartment({ orientation, segments })` composes heads, cylinders and cones into a `buckets/` `Compartment`. The first segment, if a head, faces down (left); every later head faces up (right): straight flange, then dish. **A head between other segments divides the stack** (ADR-0099, info `geometry.stack-divider` on it): its dish closes the space before it, the next segment starts at its outside apex (tangent line + depth + t, as in the body layout §16.8), its metal holds nothing, and the compartment is every inside space below the level (a full fill fills every compartment; a flat head mid-stack is a partition plate t thick). Vertical levels are from the bottom tangent line (min = −depth of the bottom dish, 0 for a flat bottom or a leading cone such as a silo hopper, whose outlet is the datum; max = top apex). Horizontal (default `bottom: 'axis'`, ADR-0099): every segment on one axis (concentric), adjacent segments meeting at one inside diameter (a change of diameter needs a cone), levels from the bottom of the largest ID (0 … D_max); an element of inside radius r sees the level y − (R_max − r), a cylinder holds its circle segment below that × length, a head `headHorizontalVolumeM3`, and a cone `horizontalConcentricFrustumVolumeM3(r1, r2, L, y′)` (y′ from the bottom of its larger end, s = y′ − max(r1, r2)) = L/(r2 − r1)·[G(r2) − G(r1)], G(r) = πr³/3 (s > 0) or 0 (s ≤ 0) for r ≤ |s|, else (r³/3)·acos(−s/r) + (2s/3)·r·√w − (s³/3)·ln((r + √w)/|s|) with w = r² − s² (closed form of ∫ segment(r, s) dr; the log term vanishes at s = 0; equal radii → segment × L). Example: r 500 → 1000 over 1000 at y′ = 500 (s = −500) → 2π/9 − √3/3 + ln(2 + √3)/12 = 0.230528 m³; at the axis, half the frustum. With `bottom: 'flat'` (horizontal only, ADR-0064) the segments may differ in diameter freely: every segment stands on one bottom line (an eccentric, flat-bottom stack such as a kettle's), levels run 0 … the largest ID, a cylinder holds its circle segment below the level × length, a head `headHorizontalVolumeM3` at the same level, and a cone `horizontalFrustumVolumeM3(r1, r2, L, y)` = L/(r2 − r1)·[G(r2) − G(r1)], G(r) = πr³/3 for r ≤ y/2, else (r³/3)·acos(1 − y/r) − w^{5/2}/(12y²) + (2/9)·w^{3/2} + y²·w^{1/2}/12 with w = 2yr − y² (closed form of ∫ segment(r, y) dr; equal radii → segment × L). Example: r 500 → 1000 over 1000 at y = 1000 → (0.25π + 4/9) m³ = 1.22984 m³; full = the right frustum's πL(r1² + r1r2 + r2²)/3. A head's straight flange lies on the shell side of its dish. Problems are `geometry.stack-invalid` or the segment's param diagnostics (paths `segments.<i>.…`), and no compartment is returned.
- **Diagnostics** follow §1.1 (`geometry.param-missing`, `-invalid`, `-negative`, `geometry.invalid` for a zero thickness, OD ≤ 2t, Rc < D/2 or rk > D/2), with path = the input field and `sourceId` from the options; an invalid head weighs 0 and has no volume. Nothing throws.

### 2.2 Sphere liquid volume (`geometry/sphere.ts`, ADR-0082)

- **Volume.** `sphereVolumeBelowM3(D, y)`: inside volume of a sphere of inside diameter D below a level y above its lowest inside point, the cap π·y²·(3r − y)/3 with r = D/2, clamped to 0 … D (full π·D³/6). Example: D 2000, y 500 → π × 500² × 2500/3 = 0.2083333π m³; y = r → half, 2π/3 m³.
- **Compartment.** `sphereCompartment(D, bottom)`: levels `bottom` … `bottom + D`, `volumeAtLevelM3(h)` = the cap at h − bottom. The element-stack builder (§16.6) gives a vessel whose only element inside the envelope is one `sphere-shell` this compartment: vertical, `bottom` = the shell's layout start (§16.8) + t, so liquid levels are body-layout elevations (datum: the sphere's outside bottom) and internals, coils and nozzles placed by elevation share the datum; horizontal, `bottom` = 0 (levels from the bottom of the inside diameter, as for any horizontal vessel). Skirts and girth flanges are outside the envelope as usual. A `sphere-shell` with any other shell, head, cone or spool (or a second sphere) has no compartment: info `element.volume-unsupported`, and liquids and computed test water report `evaluate.volume-missing`. A per-element query on the sphere uses the same rule with the element's own start at 0.
- **Displacement.** Nothing sphere-specific: items flagged `installedDuringTest` with a `levelRangeMm` in the layout datum displace through §8.1; a full fill submerges every flagged item.

## 3. Nozzles

Contract (`evaluate/nozzles`, ADR-0022) in §16.6. Per row: neck = `pipe(nps, schedule, projection + inside projection + shell penetration)`, where penetration = shell t for set-on/set-in handled as: outside projection measured from vessel OD; neck length = projection + t_shell + insideProjection. Flange from `flange(catalogue, nps, cls, type)`; blind from `flange(..., 'BL')`; bolting = count studs + 2·count heavy hex nuts from `bolting(nps, cls)`, solids of the bolting material from the row's dimensions (ADR-0023); pad = annulus(od = padRule.odFactor × neck OD (default 2.0), id = neck OD, t = shell t or fixed); davit = `preset('davit', nps)` when a company table gives a weight, else the part `builtin.manway-davit` for the row's size and class (own line `<row>:davit`, §5.1); cut-out = −1 × plate-circle(d = neck OD, t = shell t) when `cutoutDeduction`. LWN: flange dataset provides the full forged neck weight at a standard length; extra projection adds pipe at the LWN bore. Category per component: neck/flange/pad/blind/davit → `nozzle`; studs/nuts → `bolting`.

### 3.1 Projection measured from the centreline (`evaluate/nozzleProjection.ts`, ADR-0141)

The model stores the projection from the outside of the plate. Many datasheets give the distance from the vessel centreline to the flange face, and for a nozzle on a head the distance from the tangent line. `nozzleOffsetMm(body, row)` gives the part of that distance that lies inside the vessel; projection = distance − offset.

- Shell, cone, spool: the outside radius at the nozzle's elevation when that lies on its element, else at the middle of the element (`elementId`, else the first shell).
- Head: straight flange + outside depth (§2), exact for a nozzle on the axis of the head. Away from the axis the neck is longer than this, by the drop of the head at that radius.
- Tank: ID/2 + t of the course at the elevation (§7.10); a roof or bottom nozzle gives nothing.
- No such plate, or no diameter yet: nothing.

Check: ID 2400, t 12, distance 1462 → 1462 − (1200 + 12) = 250. 2:1 ellipsoidal head ID 2400, t 12, straight flange 50, distance 900 → 900 − (600 + 12 + 50) = 238.

`service` and `facing` of a row are printed in the nozzle schedule and never weighed: the flange tables give one weight per size, class and type.

## 4. Supports (built-in parametric parts)

Shipped as `Part`s with inputs bound to `shell.OD`/`shell.t`/`equipment.operatingKg` and generic defaults (ADR-0025: authored in oet-datasets `parts/`, vendored to `datasets/parts/`, ids `builtin.<name>`; rule values from `rules.supports`; one instance of `builtin.saddle-set`, `builtin.anchor-chairs`, `builtin.leg-set`, `builtin.support-lugs` is the whole set, its count an input):

- **Skirt**: the skirt shell is a body element (§16.6, fireproofing area π·OD·H); its base is `builtin.skirt-base` 1.0.0. With D = the skirt's outside diameter at its bottom (the shell OD when there is no skirt element), by arrangement `type`:
  - 1: base ring, `annulus` od = D + 2·p_out, id = od − 2·w_ring, t_ring;
  - 2: + two gussets per anchor bolt, p_out × (h_g + t_top) × t_g;
  - 3: + anchor chairs: gussets p_out × h_g × t_g and a top plate l_top × p_out × t_top per bolt;
  - 4: gussets under a continuous top ring, od = D + 2·p_out, id = D, t_top.
  Sizes follow the anchor bolt diameter `d_bolt` (table `skirt_sizes` from `support.skirt-chair-std`); §4.2 picks the bolts and the ring thickness. Bolt holes are not deducted. The older `builtin.base-ring` (width 0.08·OD, 1.5·t_skirt) and `builtin.anchor-chairs` stay for saved projects.
- **Saddles** (`builtin.saddle-set` 3.0.0, ×2 default, contact arc A = 120°): per saddle, with D = shell OD, half-angle A/2, chord k_c = sin(A/2), horn height k_h = (1 − cos(A/2))/2 and mean height of the arc k_m (all per D, table `saddle_arcs`), clear height h = 180 mm:
  - web k_c·D × (h + k_m·D) × t_p; base k_c·D × w_s × t_base; two end ribs w_rib × (h + k_h·D) × t_p; (n_ribs − 2) inner ribs w_rib × (h + k_m·D/2) × t_rib;
  - wear plate (π·(D + t_wear)·A/360 + D/10) × w_wear × t_wear (radius/10 past each horn); t_wear 0 = shell t, 8 to 18 mm.
- **Legs** (`builtin.leg-set` 3.0.0): n_legs × L_leg of a steel section picked by name (`section`, §15.3), or of NPS_leg Sch 40 pipe when NPS_leg > 0, or of the engineer's own kg_m when that is > 0; + square base plates a_base × t_base. `bracing` 1 = two crossed diagonals in each bay between neighbouring legs, 2·n_legs × √((k_bay·D)² + L_leg²) of NPS_brace pipe with k_bay = sin(180°/n_legs); L_brace is a typed total length instead.
- **Brackets** (`builtin.support-lugs` 4.0.0): per bracket two gussets (l_base wide, h_g high, w_g wide at the top, h_toe high at the outer edge) and, by arrangement `type`, 1 a base plate; 2 a base plate and a top plate l_top × w_base × t_top; 3 continuous rings round the shell instead of the plates: bottom od = D + 2·l_base × t_base, top od = D + 2·max(l_top, w_g) × t_top. Types 1 and 2 get a pad of shell t when the shell is thinner than t_free (0 = always).
- **Default sizes follow the shell OD**, never the shell thickness (ADR-0119): each part carries a step table (`saddle_sizes`, `leg_sizes`, `lug_sizes`) generated in oet-datasets by `scripts/parts/support_sizes.py`. Standard details first (`support.*-std`: saddles to 144 in, legs to 120 in, brackets to 40 kN each), load-rated tables outside (`support.saddle`, `.leg`, `.lug`). §4.2 then compares them with the vessel's own weight. A typed size always wins.

### 4.1 Storage sphere columns and bracing (`evaluate/sphere.ts`, ADR-0083)

A vessel body with `sphere` (DATA-MODEL §3, equipment type `sphere`) gets two lines after its element lines, both category `support`, source `elements`, source id the equipment (as the tank structure), outside the shell (not displacers):

- **Columns** `<eq>:sphere:columns`: `section` primitive `:section`, designation `columns.sectionId`, qty n = `columns.count`, L = `columns.length` ?? `equatorHeight` H_e. Centrelines on the sphere's outside radius R_o = OD/2 (columns tangent to the shell at the equator; section designations carry no depth), from the base plates (z = 0) to the equator.
- **Bracing** `<eq>:sphere:bracing` (when `bracing` is given): one X, two diagonals, in each braced bay (`bays` ?? n) in the vertical plane through two neighbouring columns. Chord c = 2·R_o·sin(180°/n). That plane cuts the sphere in a circle of radius c/2 centred at the equator, so its lowest point is H_e − c/2: height h = `bracing.height` ?? H_e − c/2, diagonal L = `bracing.length` ?? √(c² + h²); qty 2·bays. Example: OD 10 000, n 6, H_e 8000 → c 5000, h 5500, L = √55 250 000 = 7433.034 mm.
- **Diagnostics**: `sphere.shell-missing` (error, `body.sphere`: no `sphere-shell` element, nothing weighed); `sphere.equator-low` (warning, H_e < R_o: the sphere would reach below the bases; weighed as entered); `sphere.bracing-columns` (warning, bracing with n < 3; no bracing line); `sphere.bracing-height` (error, h ≤ 0 with no entered length; no bracing line); `sphere.bracing-bays` (info, bays > n; weighed as entered). An unknown designation is the primitive's `geometry.dataset-missing`.
- **Template defaults** (`sphereDefaultSupports(OD)`; evaluation never applies them): n = the smallest even count ≥ 4 with π·OD/n ≤ `SPHERE_DEFAULT_COLUMN_SPACING_MM` (5000), i.e. max(4, 2·⌈π·OD / 10 000⌉); H_e = OD/2 + `SPHERE_DEFAULT_CLEARANCE_MM` (2500). No public source states either; Review issue (`needs-human`). Example: OD 12 080 → 8 columns, H_e 8540.
- **Ring girder** (`builtin.ring-girder`, ADR-0106; a vertical vessel carried on a steel structure): two `annulus` rings (top and bottom) od = D + 2·b, id = D (D = shell OD binding), t = t_r; `plate-rect` gussets b − web·t_w wide × h high × t_g, qty = n_g when entered (> 0), else 4·⌈π·(D + 2·b)/(4·s_g)⌉ (at most s_g apart on the outer edge, a multiple of 4); with `web = 1` an outer web, `cylinder` d = D + 2·b basis OD, L = h, t = t_w (box girder). Defaults b 250, h 300 (clear between the rings), t_r 20, t_g 12, s_g 600, web 0 (open), t_w 12: Tonnage estimating choices, no public source (Review issue). Example: OD 3000 → rings 2 × π/4·(3500² − 3000²)·20 mm = 2 × 400.749 kg, gussets 4·⌈4.581⌉ = 20 × 7.065 kg → 942.799 kg; web = 1 adds π·3.488·0.3·0.012·7850 = 309.670 kg and narrows the gussets to 238 mm (1245.686 kg). Holding-down bolts, shims and weld metal are not modelled. The part carries an `elevation` for the sketch only; the weight does not depend on it.
- Tables are `LookupTable`s with `mode: 'step'` keyed on OD; packs replace them.

### 4.2 Sizes from the vessel's real load (`evaluate/supportChoice.ts`, ADR-0121)

The four built-in supports `saddle-set`, `leg-set`, `support-lugs` and `skirt-base` in the Supports list of a vessel or exchanger are expanded in the second pass (§16.4), after the weight of everything else is known. W = the heaviest of empty, operating and site hydrotest (a horizontal vessel also shop hydrotest; a vertical one is tested lying down in the shop), modelled + allowance, without the supports themselves. Load on one support P = W·9.81/1000/(count × sets), kN; every row of the same support shares W. The ratings below are estimates for choosing default sizes, **not a strength calculation**. The rule is that of `scripts/supports.std/choose.py` in oet-datasets.

- **Saddles.** Standard row: first `support.saddle-std` (form `concrete`) with odMm ≥ OD. It carries what the heaviest `support.saddle` row of the next diameter up carries whose web is no thicker (a thinner web in proportion). P above that: the first `support.saddle` row with 2·radius ≥ OD and loadKn ≥ P. No dimension goes below the standard row's.
- **Legs.** Standard row by OD from `support.leg-std`. It carries what the heaviest `support.leg` angle not larger and not thicker carries (a beam: the heaviest angle or pipe with no more steel and no larger radius of gyration), × min(1, F_a(L)/F_a(rated height)) for longer legs, with r = 0.3 × nominal size and K = 2. P above that: the first rated pipe leg for P and L, else the smallest Sch 40 pipe (NPS 3, 4, 6, 8 …) with f_a/F_a + f_b/(0.66·F_y) ≤ 1, never with less steel than the standard section. F_a is AISC ASD E2 with F_y 240 MPa, KL/r ≤ 200; not braced K = 2 and a side load of 0.1·P at the vessel, braced K = 1 and no bending. Base plate for 5 MPa on concrete, bending 165 MPa. A section or pipe the engineer picked is kept, and only its load is reported.
- **Brackets.** By load only: standard types A and B (about 25 and 40 kN: what the heaviest rated `short` bracket not taller carries), then `support.lug` rows with plates of 8 mm or more. 4 brackets to OD 2500, 8 above, and 8 when 4 of the largest cannot carry W; a typed number is kept.
- **Skirt base.** M = 1.0 kN/m² × OD × H²/2, H from the base to the top of the vessel. Compression 4M/D + W, uplift 4M/D − W_empty. The first `support.skirt-base` row of the next diameter up for both gives the anchor bolts (number and diameter) and the least ring thickness; the chair is the `support.skirt-chair-std` row of the bolt. Bolts to 25.4 mm on a light base get gussets only (`type` 2), others anchor chairs (3). A typed bolt diameter keeps the same bolt steel area, in groups of four. The wind pressure is an estimate (Review issue).
- **Nothing published carries it**: the largest row is used with `support.beyond-tables` (warning).
- **Order**: a typed value wins, then the value chosen here (`source: 'selected'`), then the part's table. A pack table that replaces a part's table is the company's own: nothing is changed (`rule: 'company'`). A part of the same id from the library or the project is not touched.
- **Result**: `PartUseResult.check` gives the rule (`standard`, `heavier`, `calculated`, `beyond`, `typed`, `company`), number of supports, load, weight and its condition, and the ratings; `inputs[].auto` is the automatic value beside each typed one.

Example: 3200 ID × 16, 20 m between tangent lines, shop hydrotest 201.4 t on two saddles → 988 kN each. The 132 in standard saddle (15.875 web) carries about 630 kN; the 3200 mm / 1200 kN saddle gives web 20, base 25, width 300.

## 5. Internals, platforms, insulation

- Trays: count = floor((topEl − bottomEl)/spacing) + 1 unless entered. Deck = `area(π/4·ID², preset('trays', presetId ?? 'GENERIC').kgPerM2)` (the vendored preset has one generic row). Support ring auto-line: annulus(od = ID, id = ID − 2·w, t) with w default 60 mm, t 10 mm, in the shell material; bolting bar ignored unless preset exists. Category: deck → `tray`, ring → `welded-internal`.
- Packing: `volume(bed height × π/4·ID², kgPerM3)` (item rate, else `preset('packing', presetId)`); support grid → `area` item category `welded-internal`, hold-down → `area` category `packing` (loose), rate typed or `preset('packing-support' | 'packing-holddown', presetId).kgPerM2`; distributors → fixed, category `packing`.
- Demister: `area(A, kg/m²)`, A = item area else π/4·ID²; kg/m² = item rate else `preset('demister', presetId).kgPerM3` × 150 mm pad; category `packing` (loose), `welded` → `welded-internal`.
- Platforms: D_in = OD + 2·t_ins + 2·clearance (t_ins = insulation on the shell, clearance default 50 mm), D_out = D_in + 2·width; area = (span/360)·π/4·(D_out² − D_in²) × preset kg/m² (grating only; framing is not in the preset); handrail = outer arc length (span/360)·π·D_out × kg/m (default `preset('handrail', 'PIPE RAILING 1-1/2 SCH 40')`); ladder = height × kg/m + height × cage kg/m; clips = part × count → `welded-external`. Contract in §16.7 (ADR-0027).
- Insulation: area = outside surface of selected elements (cylinder π·(OD+2·tins)·L, heads outside area at OD+2·tins) × (1 + extraPct); mass = area·tins·ρ + area·cladding kg/m². Reported with area, thickness, density, cladding, mass. Builder contract in §16.6 (dished heads: inside surface offset by t + tins, plus the straight flange; cones π·(mean OD + 2·tins)·slant; flat heads π/4·(OD + 2·tins)²; an empty element list covers every element except skirts and girth flanges).
- Lining: inside area × (t·ρ or kg/m²).

### 5.1 Attachments and internals sized from tables (`evaluate/attachmentChoice.ts`, ADR-0133)

Built-in attachments follow the vessel through their formulas and bindings (§15.3, §16.3). These also take sizes from the `attach.*-std` datasets, through the dataset resolver, so a value typed in the data book is used. The choice ranks as `selected`: below typed values and formulas, above the part's own table and default. Sizes are for a realistic weight, **not a design**.

| Part | Dataset | Row |
| --- | --- | --- |
| `pipe-support` | `attach.pipe-support-std` | next pipe size up, next distance from the shell up; of those the form that needs the fewest brackets for the run, then the single angle before the channel forms. Weight each = `massKg`, else section kg/m × arm |
| `pipe-guide` | `attach.pipe-guide-std` | next pipe size up, next distance up |
| `manway-davit`, `manway-hinge` | `attach.manway-davit-std`, `attach.manway-hinge-std` | next manhole size up, next flange class up |
| `top-davit` | `attach.column-davit-std` | smallest load, then reach, that covers both |
| `skirt-openings` | `attach.skirt-opening-std` | last row not larger than the skirt; two vents up to OD 762 |
| `insulation-support-ring` | `attach.insulation-ring-std` | next insulation thickness up; spaced bars on a horizontal vessel |
| `locking-studs` | `attach.locking-stud-std` | next stud diameter up |
| several | `attach.detail-std` | single dimensions, listed in `ATTACHMENT_DETAILS` |

"Next up" allows 2 % (50 mm of insulation is the 2 in row). When the table stops below what is needed, its largest row is used with `attachment.beyond-table` (warning). Without the datasets the part's defaults hold. `PartUseResult.sizedBy` says what the row was picked for.

## 6. Exchanger specifics

- OTL = shell ID − clearance(type): fixed/U → 2·(shell ID ≤ 600 ? 8 : 12) mm approx (settings); split floating (S) → shell ID − (gasket/bolting allowance from table by ID, e.g. 60–110 mm); pull-through (T) → larger table. All in `preset('otl-clearance', tema)` editable.
- Tube count estimate: N ≈ C·(π/4·OTL²)/(pitch² · k) with k = 0.866 for 30°/60° (triangular), 1.0 for 45°/90°, C = 0.9–1.0 calibration (settings), minus lane deduction: passes−1 lanes × laneWidth × OTL / (pitch²·k) and impingement deduction. Result rounded to a multiple consistent with passes. Mark `countEstimated`. A real layout generator (grid points inside OTL circle minus lanes) is the preferred implementation and also drives the preview; the formula is the fallback/test oracle. As built: §6.2.
- Tubesheet: plate-circle(od, t) − N × plate-circle(tube OD + 0.4 mm, t) (hole clearance setting). As built: §6.5.
- Baffle: disc area of OTL-clearance diameter clipped by chord at cut % (segment formula) − tubes in that region × hole area, × t. NTIW: additionally no tubes in windows → tubes counted only in the central band. Support plates: full disc minus holes. As built: §6.4 (the disc is the baffle diameter, shell ID − baffle-to-shell clearance).
- Tubes: N × L_eff × kg/m; U-tubes: straight legs 2·L + bend lengths π·R_bend per row (mean). As built: §6.5.
- Bundle weight = tubes + tubesheets(stationary + floating) + baffles + tie rods/spacers + partition plates + impingement + floating head cover + backing ring + longitudinal baffle. As built: §6.6.
- Liquids: shell side volume = shell inside volume − tubes outer volume − baffle volume; tube side = N·π/4·ID_tube²·L + channel/bonnet volume. As built: §6.6.

### 6.1 TEMA type, default stack and OTL (`exchanger/`, ADR-0055)

- **Letters** (TEMA RCB Figure N-1.2): front `TEMA_FRONT` A, B, C, N, D; shell `TEMA_SHELL` E, F, G, H, J, K, X; rear `TEMA_REAR` L, M, N, P, S, T, U, W; names in `TEMA_NAMES` for the selector. `parseTema` trims and upper-cases; anything else is unknown.
- **`temaConfig(tema)`** (`undefined` for an unknown shell or rear letter): rear L/M/N → bundle `fixed`, tubesheets `fixed` + `fixed`, expansion joint applicable (not fitted by default); U → `u-tube`, one `stationary`; P/S/T/W → `floating`, `stationary` + `floating`. Floating head cover for S and T, split backing ring for S only. Longitudinal baffle for F, G, H; kettle for K. `otlKey` = `OTL_PRESET_KEY[rear]`: L/M/N `FIXED`, U `U-TUBE`, S `SPLIT-RING`, T `PULL-THROUGH`, P `OUTSIDE-PACKED`, W `EXTERNALLY-SEALED`. `temaDefaultTubesheets(tema, t)` gives those tubesheets at thickness t.
- **`temaDefaultStack(input, newId)`** seeds the element stack front → rear, ID basis, roles alongside. Channels and shell covers are `spool` elements, so the first `shell` stays the shell for bindings and hosts; tubesheets are not elements.

  | Letter | Elements |
  | --- | --- |
  | front A, C, N, D | flat cover (`head-flat`, t = coverThickness) + channel (`spool`, channelLength) |
  | front B | bonnet: 2:1 head (`head-ellip`, straightFlange) + channel |
  | shell E, F, G, H, J, X | `shell` (shellId × shellLength) |
  | shell K | port `shell` (channelLength) + `cone` (shellId → kettleId, (kettleId − shellId)/2 / tan 30°) + kettle `shell` (rest of shellLength; < 0 → 0 and `tema.stack-length`) |
  | rear L, N, W | channel + flat cover |
  | rear M, P | channel + 2:1 head |
  | rear S, T | shell cover: `spool` (channelLength) + 2:1 head on the last shell's diameter |
  | rear U | 2:1 head on the last shell's diameter |

  Seeds when not entered (`DEFAULT_TEMA_STACK`, product choice): channel length max(300, 0.5 × shell ID); 2:1 heads at the shell thickness with a 50 mm straight flange; flat covers 3 × shell thickness; kettle ID 1.5 × shell ID. D is seeded like A. An unknown letter leaves its part out (`tema.letter-unknown`, path `tema.<pos>`).
- **Body checks** (`temaDiagnostics`, run by the element-stack body builder on every exchanger, warnings): `tema.letter-unknown` (`body.tema.<pos>`); `tema.tubesheets-mismatch` (`body.tubesheets`) when entered tubesheet types, in order, differ from the rear head's (an empty list is not yet entered, not a mismatch); `tema.u-tube-mismatch` (`body.tubes.uTube`) when U-tubes and rear head U disagree.
- **OTL** (`exchangerOtl(datasets, body)`): shell ID of the first `shell` element (OD basis: d − 2t) − clearance, clearance = `otlClearanceMm(row, ID)` = ID ≤ `idBreakMm` ? `clearanceSmallMm` : `clearanceLargeMm` (diametral, mm) from `preset('otl-clearance', otlKey)`, so pack, library and project overrides apply and the row is recorded as used. The table has `FIXED` and `U-TUBE` (600, 16, 24) and, as an estimate, `SPLIT-RING` (1000, 60, 110; ADR-0142), whose note ends `, gap estimated`; the other floating heads need an override row or an entered number of tubes. Errors, no OTL: `tema.letter-unknown`, `exchanger.shell-missing`, the resolver's `dataset.*`, `dataset.value-missing`, `exchanger.otl-invalid` (clearance ≥ ID). Note `OTL = 1000 − 24 = 976 mm (shell ID > 600)`. `exchangerTubeCount` (§6.2) is its caller; the body builder reaches it through the tubes and tubesheets (§6.5).

### 6.2 Tube layout and count (`exchanger/layout.ts`, `count.ts`, ADR-0056)

Coordinates on the tubesheet face: origin on the shell axis, y up (towards the inlet nozzle), mm. Centre limit Rc = (OTL − OD)/2: a tube is inside when its centre satisfies x² + y² ≤ Rc².

- **Lattice** (`layoutDeg`, TEMA RCB-2.4 with crossflow vertical): 30° rows along x, a = p, rows b = p·√3/2 apart, odd rows shifted a/2; 60° the same turned 90° (rows along y); 90° a = b = p, no shift; 45° a = p·√2, b = a/2, odd rows shifted a/2. Unit cell a·b = p²·√3/2 (30°, 60°) or p² (45°, 90°).
- **Lanes** (`tubeLanes`, ADR-0065): 1 pass none; 2 passes, and U-tubes with any even count, a horizontal centre lane plus passes/2 − 1 vertical lanes at x = −Rc + i·2Rc/(passes/2); straight tubes with even passes ≥ 4, passes/2 − 1 horizontal lanes at the chords that cut the centre circle into passes/2 bands of equal area (`equalAreaOffsets`: Rc²·acos(d/Rc) − d·√(Rc² − d²) = i·πRc²/(passes/2), so 6 passes → d = ±0.26493·Rc, 8 → 0, ±0.40397·Rc) plus a vertical centre lane (4 = quadrants, 6 = 3 × 2, 8 = 4 × 2); odd passes (straight tubes only) passes − 1 vertical lanes at x = −Rc + i·2Rc/passes. A tube centre closer than the half width to a lane's centre line is excluded: half width = laneWidth/2 + OD/2 (laneWidth = clear gap between tube surfaces); for U-tubes the centre lane is the bend lane, half width max(laneWidth/2 + OD/2, R_min bend). Defaults `DEFAULT_TUBE_LAYOUT`: laneWidth 16 mm, R_min = 1.5 × OD (product defaults, issue #91).
- **Generator** (`tubeLayout(input)`): the lanes cut the circle into `passes` compartments (top band first, left → right). Each compartment has its own lattice: the row axis is anchored at the lane edge it touches (first row a half width from the lane centre line, rows going away from it), centred on the axis where unbounded; along a row likewise, and a band bounded by lanes on both sides is anchored at its low edge. **Impingement plate** (`impingement.width`, `thickness`): plate top on the chord of width w of the OTL circle, y_top = √((OTL/2)² − (w/2)²); tube centres above y_cut = y_top − t − OD/2 are removed. **U-tubes** keep only legs paired (x, y) ↔ (x, −y) across the bend lane: `tubeCount` = holes/2, bend radius = y, `uTube.bendLengthTotalMm` = Σ π·R, with min/max/mean R. Output: hole centres with their compartment (preview data), `holeCount`, `tubeCount`, `compartmentHoles`, lanes, `ctlMm`, `impingementCutMm`. Errors (`tubeLayoutDiagnostic`): `exchanger.passes-invalid`, `exchanger.u-tube-passes` (odd), `exchanger.pitch-too-small` (pitch ≤ OD), `exchanger.otl-too-small`.
- **Area formula** (`tubeCountFormula(input, C = 1)`, test oracle and fallback): holes = C·(π·Rc² − Σ chord·w_eff + Σ crossings w_eff,h·w_eff,v − impingement segment)/(a·b). Chord = 2√(Rc² − offset²); w_eff = max(0, 2·half width − lattice period across the lane) (period b for a lane parallel to the rows, else a/2 for a shifted lattice, a otherwise), plus period/4 on a lane per neighbouring band bounded by parallel lanes on both sides; segment = Rc²·acos(y_cut/Rc) − y_cut·√(Rc² − y_cut²). `tubeCount` rounds down: straight tubes to a multiple of passes, U-tubes ⌊holes/2⌋. On a 1000 mm shell the generator is within 2 % of it up to 6 passes (about 4 % at 8, where the narrow bands quantise).
- **Estimator** (`exchangerTubeCount(datasets, body, options?)`): `exchangerOtl` (§6.1) → `tubeLayout` with the body's tube OD, pitch, layout angle, passes, U-tube flag and `impingement` plate, and the options' lane width, R_min, calibration and `maxLayoutHoles` (50 000; above it the formula is used, info `exchanger.layout-formula`). Returns `countEstimated` (U-tubes counted once), `holesEstimated`, `count` = `tubes.count` (datasheet, wins) ?? `countEstimated`, `source`, `method`, the layout, the formula check, the OTL and a note (`13 tubes estimated: 90° layout, pitch 25 mm, OD 19 mm, 1 pass inside OTL 120 mm (area check 12.8 holes)`). **NTIW baffles** (`baffles.type = 'ntiw'`, ADR-0063): no tubes in the windows, so the estimate keeps only tube centres in the band |y| ≤ d = shell ID·(0.5 − cut) (`ntiwBandMm`; cut = `cutPct`, else `DEFAULT_BAFFLES.cutPct` 25 %; on the chord counts, as for the baffle holes of §6.4): the layout's holes outside it are dropped and its counts and U-bend statistics recounted (U-tube legs are mirrored across y = 0, so pairs stay whole); the area formula is multiplied by the band's share of the centre-limit circle, 1 − 2·seg(Rc, d)/(π·Rc²), and rounded as before; the note adds `NTIW band |y| ≤ d mm`. Example: OTL 120, 90°, pitch 25 → 13 tubes; NTIW 25 % of ID 136 → d = 34 → 11. A datasheet count more than 10 % off the estimate gives info `exchanger.tube-count-differs` (`body.tubes.count`). Tie rods do not take tube positions here. Against the published table (`tubecount.ch330`, page-1 rows with a printed OTL, 197 rows, shells 8–19¼ in, 18–410 tubes; 30° for its triangles, 90° for its squares, lane 16 mm) the layout is within ±2 % on 66 rows (1 pass 19/42, 2: 22/41, 4: 11/41, 6: 8/40, 8: 6/33); mean error per pass count −0.1, +0.7, +2.2, −5.9, −6.1 %, RMS 4.9–16 %. No lane width or pattern tried reaches ±2 % on every row, and neither does the area formula fitted to the table, so the original ROADMAP acceptance was restated to this accuracy, accepted by the maintainer on 2026-12-02 (ADR-0065, #102); `test/exchanger/tubecount-table.test.ts` checks it. Called once per exchanger by the body builder through `tubeBundleItems` (§6.5).

### 6.3 Bundle hardware (`exchanger/hardware.ts`, ADR-0057)

`bundleHardwareItems({ equipment, datasets })`, called by the element-stack body builder for every exchanger, turns the entered hardware into lines. Every line is sourced `elements` from the equipment id, id `bundleLineId(eq, key)` = `<eq>:<BUNDLE_LINE[key]>`. Nothing is added that the body does not hold (PRD §7: warn, never infer).

| Line | From | Primitives | Category, side | Material |
| --- | --- | --- | --- | --- |
| `<eq>:tie-rods` | `tieRods` (count > 0) | `:rods` solid bar `tube(od = d, wall = d/2, L)` × count; `:spacers` `tube(tube OD, tube wall, L − baffles.count × baffles.thickness)` × count | welded-internal, shell | rods: `baffles.materialSpecId`, plate form; spacers: `tubes.materialSpecId`, tube form |
| `<eq>:partition-plates` | `partitionPlates` (count > 0) | `:plate` `plate-rect(w = length, h = height, t)` × count | welded-internal, tube | the front channel (last `spool` before the first `shell`), plate form |
| `<eq>:impingement` | `impingement` | `:plate` `plate-rect(width, length, t)` | welded-internal, shell | `baffles.materialSpecId`, plate form |
| `<eq>:longitudinal-baffle` | `longitudinalBaffle` | `:plate` `plate-rect(length, height, t)` | welded-internal, shell | `baffles.materialSpecId`, plate form |
| `<eq>:floating-head-cover`, `<eq>:backing-ring`, `<eq>:expansion-joint` | `floatingHead`, `backingRing`, `expansionJoint` part instances | the part's (`builtin.floating-head-cover`, `builtin.backing-ring`, `builtin.expansion-joint`, bound to `shell.ID` / `shell.OD` of the first shell, §16.3) | the part's (`pressure`) | the part's forms |

- **Spacers** are the exchanger tube (`exchangerTubeDims`: `wallBasis` mm as entered; BWG → `datasets.tube(od, gauge)` from `tube.tema`, its row in the line provenance). Without an entered baffle count there is no baffle deduction and the basis says so. Diagnostics: `exchanger.spacer-fit` (warning, `body.tieRods.diameter`) when the rod is not smaller than the tube bore; `exchanger.spacer-length` (error, `body.tieRods.length`, spacers left out) when the baffles use up the rod; a failed tube lookup is the resolver's `dataset.*` on `body.tubes.wall` and leaves the spacers out. Rods are always weighed. Example: 6 rods Ø12 × 5000 = 6 × π × 7850 × 6 × 6 × 10⁻⁶ × 5.0 = 8.478π = 26.63 kg.
- **TEMA checks** (`bundleHardwareDiagnostics`, warnings; the entered item is still weighed): `exchanger.floating-head-missing` / `-unexpected` (rear S, T), `exchanger.backing-ring-missing` / `-unexpected` (rear S), `exchanger.expansion-joint-unexpected` (not fixed tubesheets), `exchanger.longitudinal-baffle-missing` / `-unexpected` (shells F, G, H). None for an unknown letter.
- **Seeding** (`temaDefaultBundleParts(tema, partVersion)`): rear S → floating head cover + backing ring; T → cover; each `{ partId, partVersion, qty: 1 }` with the loaded built-in's version (none loaded → left out), inputs at the part defaults. The UI writes them into the body when the TEMA type is applied, as it does the default stack. An expansion joint is never seeded.
- Tubes and tubesheets (§6.5) and baffles (§6.4) complete the bundle, so nothing is reported `evaluate.builder-missing` for it; the bundle weight (M5 item 7) sums the tubes, tubesheets, baffles and these lines except the expansion joint (shell).

### 6.4 Baffles (`exchanger/baffles.ts`, ADR-0060, ADR-0134)

Same coordinates as §6.2 (crossflow vertical, y up), so cut chords are horizontal. Product defaults `DEFAULT_BAFFLES` (options, not persisted; review issue): baffle-to-shell diametral clearance 5 mm, tube hole = OD + 0.8 mm, cut 25 % (single, NTIW) or 20 % (double) when `cutPct` is not entered (info `exchanger.baffle-cut-default`).

- **Count** (`baffleCount`): `baffles.count` when entered; else from `spacing` over span = `tubes.length` − Σ tubesheet thickness, count = ⌈span / spacing⌉ − 1 (no space longer than the spacing); neither → `exchanger.baffle-count-missing` (warning, no line). Count 0 → no line.
- **Outlines** (`bafflePlates`): R = (shell ID − clearance)/2, ID of the first `shell` (OD basis d − 2t); cut c (fraction of shell ID, 0 < c < 0.5 else `exchanger.baffle-cut-invalid`) puts the window chord at d = ID·(0.5 − c); seg(R, d) = R²·acos(d/R) − d·√(R² − d²) (`circleSegmentArea`).
  - single: πR² − seg(R, d); plates alternate window up (plate y ≤ d) and down (y ≥ −d), the first up: ⌈n/2⌉ up, ⌊n/2⌋ down.
  - NTIW: the same outline; tubes only in the band |y| ≤ d, so every plate carries the band's holes (a datasheet count lies wholly in the band). The tube count itself keeps only the band's tubes (§6.2, ADR-0063).
  - double: centre plates |y| ≤ d, outline πR² − 2·seg(R, d), ⌈n/2⌉ of them, alternating with ⌊n/2⌋ wing pairs |y| ≥ d_w = c·ID, each wing seg(R, d_w) (the wing window has the outer windows' total height). Wings overlap the centre plate while c < 0.25, else `exchanger.baffle-overlap` (warning).
  - support: πR², all holes.
  - helical: `count` is the number of turns, ⌈span / spacing⌉ from the pitch of one turn. Four quarter plates a turn, tilted by β = atan(pitch / (√2·D)), D = 2R, so that neighbours touch at the shell: one plate (πD²/16)/cos β. One turn has the holes of one full plate. With turns and no pitch entered, pitch = span / turns. Example: D 131, pitch 200 → β = 47.19°, plate 4958.5 mm², 60 plates on 3000 mm.
  - rod: a flat ring OD D, width max(25, 0.03·ID), thickness `baffles.thickness`, and rods of diameter pitch − tube OD in every second lane: length in one baffle (π/4·D²)/(2·pitch). No tube holes. A 30° or 60° layout has no straight lanes: `exchanger.rod-baffle-layout` (info).
- **Holes per plate**: layout hole centres (§6.2) on the plate side of its chord (on the chord counts), scaled to the bundle as round(region × holes / holes estimated), where holes = datasheet `tubes.count` (× 2 for U-tubes) or the estimate. Without a drawn layout (formula method) round(f × holes), f = the centre-limit circle's area share in the region (info `exchanger.baffle-holes-area`). If the tube count fails (e.g. no OTL row) the plates are weighed without holes and `exchanger.baffle-holes-missing` (warning) carries the reason.
- **Line** (`baffleItems`, called by the element-stack body builder after the tubes (§6.5), whose tube count it reuses via `options.tubes`): `<eq>:baffles`, source `elements`, category `welded-internal`, shell side, in `baffles.materialSpecId` (else the plate form default). Per plate group a solid `volume` primitive (`:plates`, `:centre`, `:wings`, `:rings`, and `:rods` as a round `bar`; volumeM3 = outline × t, areaM2 = outline, qty = plates, form `plate`, note `baffle A = π/4·131² − seg(R 65.5, d 34) = 0.01098 m² × t 6`) and one `plate-circle(hole Ø, t)` at qty −holes (`:holes`, note `tube holes 2 × 12 + 1 × 12`). Tie rods take no hole here.

### 6.5 Tubes and tubesheets (`exchanger/tubes.ts`, ADR-0059)

`tubeBundleItems({ equipment, datasets }, options?)`, called by the element-stack body builder for every exchanger before the hardware of §6.3. Lines are sourced `elements` from the equipment id, category `pressure`, ids `tubeLineId(eq)` = `<eq>:tubes` and `tubesheetLineId(eq, i)` = `<eq>:tubesheet-<i>` (i as in `body.tubesheets.<i>`).

- **Count** N: `exchangerTubeCount` (§6.2): `tubes.count` (datasheet) wins, else the estimate. When the estimate fails (no OTL row, e.g. the floating-head keys in oet-datasets 1.0.0; bad layout input) and a datasheet count is entered, the count is used and the failure is reported as a **warning** (same code, path); without a datasheet count it stays an error, there is no tubes line and the tubesheets are weighed without holes (`exchanger.tubesheet-holes-missing`, warning, `body.tubesheets.<i>`). Its info diagnostics (`exchanger.tube-count-differs`, `exchanger.layout-formula`) pass through. The line label says `Tubes × N (datasheet)` or `(estimated)`; the basis leads with the count note of §6.2.
- **Tubes** (`<eq>:tubes`, tube form, `tubes.materialSpecId`; OD and wall from `exchangerTubeDims`, §6.3, BWG rows in the provenance): straight `:tubes` = `tube(OD, wall, L)` × N, L = `tubes.length` (overall). U-tubes (L = straight leg length): `:legs` = `tube(OD, wall, 2·L)` × N and `:bends` = `tube(OD, wall, π·R̄)` × N, R̄ = the layout's mean bend radius (`uTube.meanBendRadiusMm`, so a datasheet count takes the layout's mean bend), or on the formula path `uTubeMeanBendRadiusMm(Rc, a)` with Rc = (OTL − OD)/2 and a = the bend lane half width: R̄ = (2/3)(Rc² − a²)^{3/2} / (Rc²·(π/2 − asin(a/Rc)) − a·√(Rc² − a²)) (centres spread evenly over the segment a ≤ y ≤ Rc; a = 0 → 4Rc/(3π)). U-tubes without a layout (estimate failed) → `exchanger.u-bend-unknown` (error, `body.tubes`), legs only. A failed BWG lookup is the resolver's `dataset.*` on `body.tubes.wall` and leaves the tubes out. Example: 100 × 19.05 × 2.11 × 6000 = 100 × π × 7850 × 16.94 × 2.11 × 10⁻⁶ × 6.0 = 168.35π = 528.9 kg.
- **Tubesheets** (one line per `tubesheets[i]`, label `Fixed tubesheet 1`, `Stationary tubesheet`, `Floating tubesheet`, numbered when a type repeats): `:plate` = `plate-circle(OD, t)` and `:holes` = `plate-circle(tube OD + c, t)` × −holes, plate form in the tubesheet's `materialSpecId` (else the plate form-default). holes = N (straight), 2·N (U-tubes). c = `holeClearanceMm`, default `DEFAULT_TUBESHEET.holeClearanceMm` = 0.4 mm (an option, not persisted). OD not entered → first shell OD for `fixed` and `stationary`, shell ID for `floating`, with `exchanger.tubesheet-od-default` (info, `body.tubesheets.<i>.od`); no shell → `exchanger.tubesheet-od-missing` (error, no line). OD below the OTL → `exchanger.tubesheet-od-small` (warning). `t` is the base metal; tie-rod holes are not deducted (blind tapped). Example: OD 1040 × 50, 100 holes Ø19.45: π/4 × 1.040² × 0.050 × 7850 − 100 × π/4 × 0.01945² × 0.050 × 7850 = 106.132π − 3.712π = 102.42π = 321.8 kg.
- **Cladding** (`tubesheets[i].cladding`, the lining layer shape; `elementIds` ignored): `:cladding` on the tubesheet line over the net face A = π/4·(OD² − holes·(tube OD + c)²)/10⁶ m², as the lining builder (§16.10): `kgPerM2` → `area(A, kgPerM2)`; `thickness` + `density` → `area(A, t/1000 × ρ)`; `thickness` + `materialSpecId` → solid `volume(A × t/1000)` of that spec; else `exchanger.cladding-rate-missing` (error, `body.tubesheets.<i>.cladding`, tubesheet still weighed). Material = the layer's spec (plate form).
- Not here: tube-side volume and the tube displacement on the shell side (§6.6), baffles (§6.4). `tubeBundleItems` also returns the tubes as weighed (`tubes`: count, OD, wall, straight length per tube L or 2·L, bend length π·R̄, legs 1 or 2) for §6.6.

### 6.6 Bundle weight and the two sides (`exchanger/sides.ts`, `evaluate/elements.ts`, ADR-0063)

- **Sides of the stack** (`exchangerSideElements(body)`): elements before the first `shell` element are the front head (tube side); the first to the last `shell` element, with any cone or spool between them, the shell side; the elements after the last `shell` the rear head, on the shell side for rear S and T (shell cover around the floating head) and U (the head beyond the U-bends), on the tube side for L, M, N, P, W (rear channel and cover); an unknown rear letter follows the tubes (U-tubes → shell). No `shell` element → no sides. Skirts and girth flanges hold no fluid (§16.6).
- **Shell side** (gross): the shell-side elements as one stack (`vesselCompartment`, §2.1), levels as for a vessel (horizontal: 0 … shell ID from the bottom of the ID; vertical: from the bottom tangent line of the lowest shell-side element). A horizontal shell side with a cone (a kettle) is always a flat-bottom stack (`bottom: 'flat'`, §2.1, ADR-0064; never the concentric default of ADR-0099): the port shell, cone, kettle shell and rear head stand on one bottom line, as in an eccentric kettle whose bundle rests near the bottom, and levels run 0 … the kettle ID from that line (info `exchanger.shell-flat-bottom`, `body.elements`). The element weights stay those of the concentric elements (a kettle's eccentric cone is weighed as a concentric one of the same diameters and length). Example: port Ø1000 × 1000, cone Ø1000 → Ø2000 over 1000, kettle Ø2000 × 4000: full 4.8333π m³; at level 1000, 0.25π + (0.25π + 4/9) + 2π = 2.5π + 4/9 m³. A stack error gives `geometry.stack-invalid` on the element and no sides (`evaluate.volume-missing`).
- **Tube side** (gross): the front head stack + the rear head stack when it is on the tube side + the tube bores `tubeBoreM3` = N·π/4·(OD − 2·wall)²·(straight + bend) (over the whole tube length, through the tubesheets). Its level range is the shell side's, and at a level it holds the shell side's filled fraction of its full volume (an approximation: tube-side levels are rare; full is exact). Needs the tubes line (a tube count and dimensions) and the shell side; else no tube side, and its liquids and test water are `liquid.compartment-missing` errors. The inside of a floating head cover (S, T) is in neither side (the part's dish is not a stack element): a known under-count of the tube side, small beside the bores.
- **Compartments** (§8.1): `side: 'tube'` → tube side; `'shell'` or no side → shell side; `elementId` → that element alone (as for vessels). `testSides = ['shell', 'tube']`, and an operating liquid with neither side nor element goes to the shell side (`ctx.defaultSide`, info `liquid.side-default`, `liquids[i].side`). `bodyCompartment(equipment, settings, query, datasets?)` returns the same gross sides for the UI; the tube side needs `datasets` (tube count).
- **Displacement by the bundle** (`placeBundleItems`): the bundle is in for both tests (PRD §6: shell side tested with the bundle in) and in operation, so its lines are flagged `installedDuringTest`, placed on their side, and displace through the liquid lines (§8.1), each one named in the `:displaced` primitive's basis: tubes by their **outside** volume on the shell side, `tubeOutsideInShellM3` = N·π/4·OD²·(straight + bend − legs·Σ t_tubesheets) (legs 1 straight, 2 U-tubes; the length inside the tubesheets is outside the shell side), set as the item's `displacementM3`; a floating tubesheet of rear S or T (inside the shell cover) by its whole disc π/4·OD²·t (its holes are filled by tubes the shell side does not otherwise lose); baffles, tie rods and spacers, impingement plate, longitudinal baffle, floating head cover and backing ring by their material volume on the shell side; partition plates by their material volume on the tube side. Fixed and stationary tubesheets sit between channel and shell, in neither fluid, and do not displace; the tube metal is not in the tube side. Every bundle displacer spans a level range and a level part-way up submerges each linearly (§8.1): the shell side's range, except that in a horizontal exchanger the bundle lies in its own shell from the bottom, 0 … the first `shell` element's ID (the same range for one diameter; a kettle's port shell band, so the bundle is covered once the level reaches the port shell's top). Example (AEL, ID 1000, shell 6000, 100 tubes 19.05 × 2.11 × 6000, tubesheets 2 × 50, 4 tie rods Ø12 × 5900 with spacers, one partition plate 1000 × 500 × 12): shell side 1.5π − 0.0535281π (tubes) − 0.0008496π (rods) − 0.0008435π (spacers) = 1.444779π m³ = 4538.9 kg of water; tube side 2 × 0.125π (channels) + 0.0329893π (bores) − 0.006 (plate) = 0.882 m³ = 883.0 kg.
- **Bundle weight** (`EquipmentResult.bundle`, exchangers only): the lines `tubes`, every `tubesheet-<i>`, `baffles`, `tie-rods`, `partition-plates`, `impingement`, `longitudinal-baffle`, `floating-head-cover`, `backing-ring` present (not `expansion-joint`, part of the shell), in line order as `lineIds`; modelled = Σ finishedKg, allowance = Σ finishedKg × allowancePct, total = modelled + allowance, per unit, whatever the lines' buckets. A fixed-tubesheet bundle cannot be pulled; its bundle weight is still reported (retubing, rigging the tube field). The report model carries it (`EquipmentReport.bundle`, PRD §19.3) and `tonnage-cli ref` checks it as `bundleKg` (ADR-0021 as amended by ADR-0063).

## 7. Tanks

- Course mass = π·(D + t)·h·t·ρ; plate count = ceil(π·(D + t)/plateLength); ordered = count × plateLength × h × t × ρ.
- Bottom (§7.5): sketch area = π/4·Db² (or π/4·(Db − 2w)² inside an annular ring of width w) × (1 + lap%) × t × ρ, Db = D + 2·t1 + 2·projection; annular ring π·w·(Db − w) × t × ρ (no lap); double bottom adds π/4·D² × (1 + lap%) × t × ρ.
- Roof (§7.6): over Dr = D + 2·t_top, cone area = π·(Dr/2)·√((Dr/2)² + h²) with h = slope·Dr/2; dome = 2π·Rd·h_cap, h_cap = Rd − √(Rd² − (Dr/2)²); flat = π/4·Dr²; × (1 + lap%) × t × ρ. Flat-roof stiffeners: section grid (§7.2) over D.
- Rafters/girders/columns (§7.7): count × length × kg/m (lengths from geometry: rafter = slant length edge to apex, girder = side of the polygon on the column ring r = Rr/2, columns = shell height + the roof's height over the edge at the column).
- Curb angle and wind girders: section kg/m × π·OD of the course they sit on, plus built-up primitives (§7.3).
- Stairs: helix length = √((π·D·turns)² + H²) × kg/m.
- Nozzles, insulation, coils and dip pipes (§7.10): nozzles on the course, roof or bottom by elevation; insulation over the shell courses and the roof grown by t_ins; coils and dip pipes from the piping list.

### 7.1 Tank builder contract (`evaluate/tank/`, ADR-0066)

- **Where.** `tankBodyBuilder` in `evaluate/tank/index.ts`; the default body builder (`elementStackBodyBuilder`) hands tank bodies to it. One file per area so the M6 items build in parallel: `courses.ts` (shell courses), `compartment.ts` (liquid volume, liquids and hydrotest §7.8), `sections.ts` + `stiffeners.ts` (§7.2), `girders.ts` (curb angle, wind girders, §7.3), `access.ts` (stairs, ladder, roof handrail, §7.4), `bottom.ts` (§7.5), `roof.ts` (§7.6), `roof-structure.ts` (§7.7), `sketch.ts` (§7.9), `hosting.ts` (§7.10). An area not built yet is an `evaluate.builder-missing` warning from `pending.ts` (none left since M6 item 5); each area's PR deleted its entry. Everything `tank/index.ts` exports is re-exported from the package root.
- **Courses** (`tankCourses(body)`, pure, for the course table and the BOM): bottom course first; elevations stack from 0 (top of the bottom plate); per course Dm = ID + t, π·Dm, `plateCount` = `coursePlateCount(Dm, plateLength)` = ceil(π·Dm / plateLength) (a perimeter within 10⁻⁹ relative of a whole number of plates orders exactly that many; at least 1), mid area π·Dm·h, volume π·Dm·h·t, ordered area n·plateLength·h and volume n·plateLength·h·t (mm → m² × 10⁻⁶, m³ × 10⁻⁹). The tank diameter is the inside diameter of every course.
- **Course lines** (`courseItems`): line `<eq>:course:<i>` (source `elements`, sourceId the equipment, category `pressure`, label `Shell course <i+1>`) of one solid `volume` primitive `:plate` (§1, ADR-0022; form `plate`, the course's `materialSpecId`, else the plate form-default): volumeM3 = π·Dm·h·t, areaM2 = π·Dm·h, orderedVolumeM3 = n·plateLength·h·t. The note carries what a checker needs: `course 1 ID 10000 × h 2000 × t 10 mm (Dm 10010, π·Dm 31,447.3 mm, mid area 62.89 m²; 4 plates × 8000 mm): solid 0.6289 m³, SA-516 Gr.70, ρ 7850 → 4,937 kg; ordered 0.64 m³ → 5,024 kg`. Ordered thickness is the nominal t (no plate-series rounding for flat plate).
- **Liquid compartment** (`tankCompartment(body)`): a vertical cylinder of the inside diameter, levels 0 … H = Σ course heights from the top of the bottom plate; full = π/4·D²·H, below level h = π/4·D²·h. A full fill (hydrotest "to top of shell", PRD §10, or a liquid with no level) stops at the top of the shell; a stated level may rise into the roof space (§7.8). One side; queries with `side: 'tube'` or an `elementId` have none (`liquid.compartment-missing`). `bodyCompartment` serves tanks the same way for the Tank tab. Example: D 10 000, H 5500 → 137.5π m³; at 3000 mm 75π m³.

### 7.2 Section grids and section arrays (`evaluate/tank/sections.ts`, ADR-0068)

- **Designations.** `sectionId` of a `SectionGrid` / `SectionArray` (and the curb angle, wind girders) is a `section.*` designation (`ISMC 100`, `W8X31`, `L 100X100X10`); the kernel searches every loaded `section.*` dataset by it (§1, `section` primitive). Mass = length × kg/m; the material is the `section` form-default (MTO lists designation and cut lengths).
- **Grid** (`sectionGridMembers(D, s)`): a square grid centred on the tank axis over a circle of diameter D. Grid lines at offsets k·s (k = 0, 1, …) while k·s < R = D/2, in both directions; a line that only touches the circle (k·s = R within 10⁻⁹ relative) is no member. Each member is the full chord 2·√(R² − (k·s)²): the centre line gives 2 members (one each way), every other offset 4 (±, each way). Crossings are not deducted (one direction is taken continuous; intercostal cutting is within the allowance). Spacing ≥ R leaves the centre cross. Example: D 10 000, s 2000 → chords 10 000 (× 2), 2000·√21 = 9165.15 (× 4), 6000 (× 4); 10 members, Σ 44 000 + 8000·√21 = 80 660.6 mm.
- **Grid line** (`sectionGridItem`): one line, one `section` primitive per offset `<id>:<k>` (designation, L = chord, qty = members); the note gives the grid, the circle it covers, the offset and the chord formula. More than 1000 members (`SECTION_GRID_MAX_MEMBERS`, e.g. a spacing typed in m) → no line, `tank.section-grid-too-dense` (error) on `<path>.spacing`.
- **Array** (`sectionArrayPrimitive`): `count` × designation × L, L = the given `length`, else the length the area builder takes from the geometry (rafter slant, column height, girder chord; M6 items 4–5), named in the note. Count 0 → nothing; no length either way → `tank.section-length-missing` (error) on `<path>.length`.
- **Bottom stiffeners** (`bottomStiffenerItems`): with `bottom.stiffeners`, line `<eq>:bottom-stiffeners` (source `elements`, category `welded-external`, label `Bottom stiffeners`) of the grid over the tank's inside diameter. Flat-roof stiffeners use `sectionGridItem` from the roof builder.

### 7.3 Curb angle and wind girders (`evaluate/tank/girders.ts`, ADR-0069, defaults ADR-0074)

- **Ring position** (`tankRingAt(body, elevation)` in `tank/ring.ts`, pure, shared with the defaults): the course with bottom ≤ elevation < top carries the ring (on a seam, the upper course); at or above the top of the shell, the top course (`aboveShell` when above). The ring is rolled on the shell outside: OD = ID + 2·t of that course, length π·OD. The section's own centroid offset is not modelled (the dataset gives kg/m only); for a 10 m tank with a 65 mm angle that is under 1.5 % of the ring length.
- **Curb angle**: line `<eq>:curb-angle` (label `Curb angle`) of one `section` primitive `:section`, designation = `curbAngle.sectionId`, L = π × OD of the top course, form `section`.
- **Wind girders**: per girder `i`, line `<eq>:wind-girder:<i>` (label `Wind girder <i+1>`): a `section` primitive `:section` at the girder's elevation when `sectionId` is given, plus each `builtUp` primitive unchanged as `:built-up:<id>` (the user enters their full geometry, e.g. an `annulus` ring plate). Both may be given (an angle plus a ring plate); both are weighed.
- All lines `welded-external`, source `elements`, sourceId the equipment, after the course lines. The note gives section, elevation, course, ID, t, OD and L, so mass = kg/m × L is recomputable.
- **Default wind girder** (`tankDefaultWindGirder(body, elevation, datasets)`, `tank/girder-defaults.ts`, ADR-0074), used when a girder has neither `sectionId` nor `builtUp`: required Z = c·D²·H cm³ (`tankWindGirderRequiredZCm3`; IS 803:1976 6.3.8.2, c = `rules.tank` row `WIND GIRDER Z COEFFICIENT` column `value`, D = ID and H = Σ course heights in m). Candidates are the `preset.wind-girder` (IS 803 Table 7) angle details C (single angle, 1 member) and D (two angles, 2 members); Z is read from `zCm3Shell5` when the course at the girder is thinner than 6 mm, else `zCm3Shell6`; mass per metre = members × the member's `section.*` kg/m; the lightest row with Z ≥ required wins (ties: first by key). The line is that section ring with qty = members, its note leading with `default IS 803 Table 7 detail …: Z … ≥ c × D² × H = … cm³ required`, and it cites the coefficient row, the Table 7 row and the section row. Details A/B (top and curb angles) and E/F (formed plates, thickness not tabulated) are never defaults; brackets of detail C/D are not modelled; the design-pressure scaling (above 1470 N/m²) is not applied. A qualifying row whose member has no section row (IS 803 sizes ISA 65X65X6, 100X75X8, 100X75X10, 150X115X10 are not in `section.is`) is skipped and, when its Z is below the chosen row's, reported as `tank.girder-default-section-missing` (warning, the girder still gets the default). No row reaches Z → `tank.girder-default-none` (warning, no line); `rules.tank` or `preset.wind-girder` not loaded → `tank.girder-size-missing` (warning, no line). Example (synthetic rows): D 10 m, H 5.5 m, c 0.059 → Z 32.45 cm³.
- **Default curb angle** (`tankDefaultCurbAngle(D, datasets)`): the `rules.tank` row `TOP CURB ANGLE n` of the first `dMaxMm` band with D ≤ dMaxMm (the row without `dMaxMm` above the last), its `section` designation and whether a section row exists (else `tank.curb-angle-default-missing`, warning). The persisted curb angle always names its section, so this is for the Tank tab to prefill `curbAngle.sectionId`; evaluation never adds a curb angle the user did not enter.
- **Problems**: above the top of the shell → `tank.girder-above-shell` (warning, path `…<i>.elevation`, weighed on the top course); a designation with no section row → geometry's `geometry.dataset-missing` (error, zero mass) on the line.
- Example (ID 10 000, top course t 6, section 6 kg/m): OD 10 012, L = 10 012π mm = 31 453.6 mm → 6 × 31.4536 = 188.7 kg.

### 7.4 Tank access (`evaluate/tank/access.ts`, ADR-0070)

- **Shell OD at an elevation** (`tankShellOdAtMm(body, el)`): ID + 2·t of the course whose band holds `el` (bottom edge inclusive, from the top of the bottom plate); above the shell the top course, below it the bottom course.
- **Stairway or ladder** (`body.stairs`): line `<eq>:stairs` (source `elements`, sourceId the equipment, category `platform`).
  - `spiral`: D_i = OD(0) + 2·t_ins + 2·(clearance ?? 50) (inner stringer; t_ins = Σ insulation layers naming no elements), w = width ?? `rules.tank` STAIR WIDTH, D_c = D_i + w, D_o = D_i + 2·w. `spiralStairGeometry`: L(D) = √((π·D·turns)² + H²) at D_i, D_c, D_o; no `turns` → the centreline climbs at rise/tread (`rules.tank` STAIR RISE / STAIR TREAD WIDTH, IS 803:1976 7.7.2): run_c = H·tread/rise, turns = run_c/(π·D_c), info `tank.stairs-turns-from-rise` on `body.stairs.turns`; neither → no line (the rules' dataset diagnostics). With `kgPerM`: `:stair` `fixed(L_c × kgPerM)` (stringer/tread inputs → info `tank.stairs-ignored`). Without: `:stringer-inner` / `:stringer-outer` `section(stringerSectionId, L_i / L_o)` (none → warning `tank.stairs-stringer-missing`); `:treads` `area(n·w·tread, kg/m²)`, n = `spiralStairTreads` = ceil(H/rise) − 1, kg/m² = `treadKgPerM2` ?? `preset('platform', treadPresetId).kgPerM2` (neither → warning `tank.stairs-tread-missing`). Handrails: `:handrail` `fixed(L_o × kg/m)` (outer), plus `:handrail-inner` `fixed(L_i × kg/m)` when clearance > `rules.tank` STAIR INNER HANDRAIL CLEARANCE (IS 803 7.7.2 b); kg/m = `handrailKgPerM` ?? `preset('handrail', DEFAULT_HANDRAIL_PRESET).kgPerM` (0 → none). The rules rows used travel as provenance. Label `Spiral stairway H <H>, <turns> turn(s)`. Example: ID 10 000, bottom course t 10, defaults (clearance 50, width 800, rise 200, tread 250) → D_i 10 120, D_c 10 920, D_o 11 720; run_c = 5.5 × 250/200 = 6.875 m, turns 0.2004; L_i 8.417, L_o 9.203 m; stringers 16 kg/m → 281.92 kg; 27 treads × 0.8 × 0.25 = 5.4 m² × 40 = 216 kg; outer rail 10 kg/m → 92.03 kg; Σ 589.95 kg.
  - `ladder`: `ladderPrimitives` (§16.7): `:ladder` `fixed(H × kg/m)`, kg/m = `kgPerM` ?? `preset('ladder', DEFAULT_LADDER_PRESET = 'STEEL FIXED LADDER').kgPerM`; `:cage` `fixed(H × cage kg/m)` when `cageKgPerM` > 0, or `cage: true` with `preset('ladder', DEFAULT_CAGE_PRESET = 'STEEL LADDER CAGE').kgPerM`. Spiral-only fields entered → info `tank.stairs-ignored`. Label `Ladder H <H>[ with cage]`.
- **Roof handrail** (`body.roofHandrail`): line `<eq>:roof-handrail` (source `elements`, category `platform`), `:handrail` `fixed((span/360)·π·OD_top × kg/m)`, OD_top = top-course OD, kg/m as the stair handrail (on `body.roofHandrail.kgPerM`); 0 → no line.
- **Platforms** (Platforms tab, §16.7) on a tank stand off `tankShellOdAtMm(body, elevation)` and the insulation above; the formulas are §16.7's.

### 7.5 Tank bottom (`evaluate/tank/bottom.ts`, ADR-0067)

- **Geometry** (`tankBottom(body, { lapPct })`, pure, for the bottom form and the BOM). Lap in force = `bottom.lapPct` ?? the effective setting `lapAllowancePct.bottom`. Shell outside at the bottom Do = D + 2·t1 (t1 = bottom course thickness); the bottom's outside diameter Db = Do + 2·projection, projection `DEFAULT_TANK_BOTTOM_PROJECTION_MM` = 50 (no field yet; Review issue).
- **Annular ring** when `annularWidth` w is entered: plates from Db in to Db − 2w, area π/4·(Db² − (Db − 2w)²) = π·w·(Db − w), × `annularThickness` (missing → the sketch thickness, warning `tank.annular-thickness-missing`). Butt-welded radial seams: **no lap allowance**. A thickness without a width → no ring, warning `tank.annular-width-missing`; w ≥ Db/2 → no ring, warning `tank.annular-too-wide`.
- **Sketch plates**: a disc of Db − 2w (inside the ring) or Db (no ring); covered area π/4·d², plate area × (1 + lap), volume × `sketchThickness`. The lap allowance also covers the sketch plates' overlap onto the annular ring.
- **Double bottom** (`type: 'double'`): an upper floor, a disc of the inside diameter D in `sketchThickness`, × (1 + lap), in addition to the lower bottom above. The interstice (spacers, sand, grating, leak-detection pipes) is not modelled: add it as attachments. The liquid compartment is unchanged (level 0 stays the top of the lower bottom plate; the interstice height is not an input).
- **Lines**: `<eq>:bottom:annular`, `<eq>:bottom:sketch`, `<eq>:bottom:upper` in that order after the courses (source `elements`, sourceId the equipment, category `pressure`, labels `Bottom annular ring`, `Bottom sketch plates`, `Double bottom upper floor`), each one solid `volume` primitive `:plate` (form `plate`, the plate form-default; the bottom has no material field): volumeM3 = plate volume, areaM2 = covered area (without lap). No ordered weight (bottom plate nesting is not modelled; the scrap % covers it). Example: D 10 000, t1 10, annular 600 × 12, sketch 8, lap 5 % → Db 10 120; ring 5.712π m² × 0.012 = 0.068544π m³ (538.07π kg CS); sketch Ø 8920: 19.8916π m² × 1.05 × 0.008 = 0.16708944π m³ (1311.65π kg CS).
- The bottom stiffener grid (`bottom.stiffeners`) is its own line, `<eq>:bottom-stiffeners` (§7.2).

### 7.6 Tank roof (`evaluate/tank/roof.ts`, ADR-0071)

- **Geometry** (`tankRoof(body, { lapPct })`, pure, for the roof form, the sketch and the supported-roof structure). Lap in force = `roof.lapPct` ?? the effective setting `lapAllowancePct.roof`, on every roof type (enter 0 for a butt-welded roof). The roof plates cover a circle of **Dr = D + 2·t_top** (t_top = top course thickness: the roof edge at the outside of the top course, where it lands on the curb angle; the plate's overhang beyond it is not modelled), Rr = Dr/2.
- **Cone** (`cone-self`, `cone-supported`): rise h = slope·Rr, slant s = √(Rr² + h²), developed area π·Rr·s (= π·Rr²·√(1 + slope²)). No slope → error `tank.roof-slope-missing` on `body.roof.slope`, no plate line. `slantLengthMm` (edge to apex) is the rafter geometry length for M6 item 5. Example: Dr 10 000, slope 0.75 → h 3750, s 6250, 31.25π m²; slope 1:16 → 25π·√257/16 m².
- **Dome** (spherical cap, also used for an umbrella roof of the same radius): rise h = Rd − √(Rd² − Rr²), area 2π·Rd·h. No radius → error `tank.roof-dome-radius-missing`; Rd < Rr → error `tank.roof-dome-radius-too-small` (a sphere that small cannot span the shell); both on `body.roof.domeRadius`, no plate line. Example: Rr 5000, Rd 13 000 → h 1000, 26π m²; a hemisphere (Rd = Rr) 2π·Rr².
- **Flat**: π/4·Dr², rise 0.
- **Plate line** `<eq>:roof:plate` (`tankRoofLineId`; source `elements`, sourceId the equipment, category `pressure`, label `Roof plates`), after the courses: one solid `volume` primitive `:plate` (form `plate`, the plate form-default; the roof has no material field): volumeM3 = area × (1 + lap) × t, areaM2 = developed area (without lap). No ordered weight (roof plate nesting is not modelled; the scrap % covers it). The note gives Dr and how it is made up, the slope/rise/slant or the dome radius/rise, the area formula with its numbers, the lap and t.
- **Flat-roof stiffeners** (`roof.stiffeners`, flat roof only): line `<eq>:roof:stiffeners` (category `welded-internal`, label `Roof stiffeners`) of the section grid (§7.2) over the **inside diameter** (the stiffeners sit under the roof inside the shell).
- **Fields of another roof type** (slope on a dome or flat roof, a dome radius on a cone or flat roof, stiffeners on a cone or dome, rafters/girders/columns on anything but a supported cone) → info `tank.roof-field-ignored` on that field; nothing weighed for them.
- **Supported cone structure** (rafters, girders, columns): §7.7.

### 7.7 Supported cone roof structure (`evaluate/tank/roof-structure.ts`, ADR-0073)

- **Layout** (IS 803:1976 Fig. 9, one ring): one centre column; the other columns at the corners of a polygon of girders on one ring of radius **r_g = Rr/2** (Rr = roof edge radius, §7.6), so inner and outer rafter spans are equal; rafters radial from the roof edge to the apex. Counts are user inputs (`roof.rafters|girders|columns.count`, each a section array §7.2); g girders expect g + 1 columns, otherwise info `tank.roof-structure-mismatch` on `body.roof.girders.count` (weighed as entered).
- **Lengths** (`tankRoofStructure(body)`, pure; an entered `length` wins): rafter = slant √(Rr² + rise²) (each rafter one radial run edge → apex, spliced where it crosses a girder; a layout with fewer inner rafters enters an average length); girder = 2·r_g·sin(π/g) for g ≥ 3 (fewer → no geometry length, `tank.section-length-missing`); centre column = H + rise, ring columns = H + rise·(1 − r_g/Rr) = H + rise/2 (H = shell height; levels from the top of the bottom plate). Section depths and the roof plate are not deducted (designations carry kg/m only). No slope → no rafter or column geometry length (`tank.section-length-missing`; the roof reports `tank.roof-slope-missing`).
- **Lines** (only on `cone-supported`, after the roof plates; source `elements`, sourceId the equipment, category `welded-internal`): `<eq>:roof:rafters` (`Roof rafters`, `:section`), `<eq>:roof:girders` (`Roof girders`, `:section`), `<eq>:roof:columns` (`Roof columns`): an entered length → `:section` count × L; else `:centre` 1 × (H + rise) and `:ring` (count − 1) × (H + rise/2). The columns stand in the liquid: flagged `installedDuringTest`, level range 0 … the tallest column. The notes give Rr, rise, r_g, g and H so each length is recomputable.
- **Checks**: no rafters on a supported cone → warning `tank.roof-structure-missing` on `body.roof.rafters`. With the `rules.tank` row `ROOF RAFTER OUTER SPACING` loaded (IS 803 6.4.4 e: rafter centres in the outer ring along the circumference), π·D / rafters above it → warning `tank.roof-rafter-spacing` on `body.roof.rafters.count`, naming the count that meets it.
- **Default counts** (`tankDefaultRoofStructure(body, datasets)`, for the Tank tab to prefill; evaluation never adds structure): rows `ROOF RAFTER OUTER SPACING` (value), `ROOF CENTRE COLUMN ONLY` (dMaxMm, Fig. 9 Note 1), `ROOF GIRDER LENGTH` (value, Note 3) and `ROOF RAFTER SPAN` (value, Note 4) of `rules.tank`. D = ID. Rafters = ceil(π·D / spacing). D ≤ the centre-only band → 1 column, 0 girders. Above it, g = the fewest girders ≥ 3 with 2·r_g·sin(π/g) ≤ girder length, columns g + 1. A rafter span (D/2 centre only, D/4 with the ring) over the rafter span row → warning `tank.roof-structure-default-large` (IS 803 adds rings for larger tanks). A row missing → `tank.roof-structure-default-unavailable`, no counts. Example (synthetic rows spacing 3000, centre-only 12 000, girder 5000): ID 19 988, t_top 6 → Rr 10 000, r_g 5000; sin(π/g) ≤ 0.5 → g 6, columns 7, rafters ceil(π·19 988/3000) = 21.
- **Roof plan** (`tankRoofPlan(body)`, drawing only; also `tankSketch(…).roofPlan`): rafter angles k·360°/n, the girder ring (radius, sides), the centre column and ring columns at k·360°/(columns − 1).
- Example (ID 9988, courses 2000 t10 + 2000 t6, slope 0.75; AA 100 10 kg/m, BB 200 20 kg/m): Rr 5000, rise 3750, slant 6250, r_g 2500; 8 rafters × 6.25 m × 10 = 500 kg; 6 girders × 2 × 2.5 × sin 30° = 2.5 m × 10 = 150 kg; columns 1 × 7750 + 6 × 5875 = 43 m × 20 = 860 kg.

### 7.8 Tank liquids, hydrotest and the roof space (`evaluate/tank/compartment.ts`, ADR-0075)

- **Levels.** Liquid and hydrotest levels are mm from the top of the bottom plate (level 0; a double bottom's interstice is not modelled, ADR-0067). `levelPct` spans the shell, 0 … H, so 90 % is 0.9·H whatever the roof. The design liquid level and SG are an operating liquid (`levelMm` or `levelPct`, density = SG × 1000 kg/m³).
- **Full fill** = to the top of the shell: `fullVolumeM3` = π/4·D²·H and `fullLevelMm` = H, so an item whose level range reaches above the shell top (a roof column, a coil placed high) displaces only its part below H (§8.1). This is the full site test and the full shop test, and an operating liquid with no level.
- **Roof space** (`tankRoofSpace(body)`): the space inside the shell (r ≤ a = D/2) under the roof surface `tankRoof` weighs (§7.6, edge Rr = D/2 + t_top), above the top of the shell; plate thickness not deducted. Height of the underside over the shell top: cone f(r) = slope·(Rr − r), dome f(r) = √(Rd² − r²) − √(Rd² − Rr²), flat 0. Below y mm over the shell top: y ≤ f(a) → π·a²·y; above, the whole space less the roof solid over y, which lies inside the shell: cone π/3·r_y²·(rise − y), r_y = (rise − y)/slope; dome the cap π·h²·(3Rd − h)/3, h = rise − y. Whole space = π·a²·f(a) + that solid at y = f(a). No rise (cone without a slope, dome without a radius or Rd < Rr) → no roof space. Example (a 5000, Rr 5006, slope 0.0625): rise 312.875, f(a) 0.375, space π·5000²·0.375 + π/3·5000²·312.5 = 2.6135417π m³; 100 mm into the roof r_y = 3406, 2.6135417π − π/3·3406²·212.875 = 1.7903657π m³. Dome Rd 10 012: rise 1341.354, space 17.2093154π m³.
- **Stated levels above the shell.** `maxLevelMm` = H + rise: a stated hydrotest level (`siteFill: 'level'`, e.g. a tight-roof test filled just above the roof-to-shell joint) or a liquid `levelMm` above H fills the shell and the roof space below it, with info `liquid.level-above-full`; above the apex it is clamped (`liquid.level-out-of-range`). A flat roof has none (max = H).
- **Displacement.** Items flagged `installedDuringTest` displace through the liquid lines (§8.1) with their `levelRangeMm` in the same datum: coils (the piping list; range from `elevation` and `height`), the columns of a supported cone roof (0 … column length, M6 item 5). An internal piping `run` (a dip pipe, a suction line, §7.10) has no level range and displaces its whole volume at any level, a small overestimate. Rafters, girders, flat-roof stiffeners, the bottom stiffeners, the curb angle, wind girders and access are outside the liquid or above the shell top and are not flagged.
- **Buckets** (PRD §6, §10). A field-erected tank uses the default rule matrix unchanged: "fabrication" = shop-fabricated plate and structure, so every course, bottom, roof plate, roof structure, curb angle and wind girder line (pressure, welded-external, welded-internal) is fabrication although it is erected on site; erection (welding, temporary attachments, scaffolding) is not a line. Stairs, ladders and handrails follow the platforms row (operating and site hydrotest only). A field-erected tank has no shop test: `hydrotest.shopFill: 'none'` gives no shop test water, and the shop hydrotest bucket is then the steel alone; a shop-built tank sets `shopFill: 'full'` (full to the top of the shell, site-fitted items out).
- Example (D 10 000, H 5500, cone 1:16, coil 0.03 m³ at 500 … 1500 site-fitted, dip pipe 0.04 m³ at 5000 … 6000): site test full = 137.5π − 0.03 − 0.04 × ½ m³; to 5600 mm = (137.5 + 1.7903657)π m³ less the displacers' submerged parts; liquid at 3000 mm = 75π − 0.03 m³.

### 7.9 Tank elevation sketch (`evaluate/tank/sketch.ts`, ADR-0072)

- **What.** `tankSketch(body, { insulationMm?, stairRules? })` (pure, mm from the top of the bottom plate, radii from the axis) gives the elevation figure the web sketch and the PDF draw: courses (bottom, top, ID radius, OD radius = (ID + 2t)/2), the bottom (outside radius Db / 2 and annular ring from `tankBottom`, §7.5; sketch plate thickness hangs below 0), the roof profile edge → apex, the curb angle (top of shell), wind girders (`tankRingAt`, elevation clamped to the shell top, `aboveShell` flagged), the stairway or ladder, the overall extents and, on a supported cone, the roof plan (`roofPlan`, §7.7: rafter angles, girder ring, columns) for a plan view. It is drawing geometry: nothing here is weighed, and a weight never reads it.
- **Roof.** Edge radius Rr = ID/2 + t_top. Cone: rise = slope × Rr, straight profile. Dome: base = √(Rd² − Rr²), rise = Rd − base, profile z(r) = √(Rd² − r²) − base over the edge in `SKETCH_DOME_SEGMENTS` (24) steps. Flat: rise 0. A cone without a slope, or a dome without a radius or with Rd < Rr, gives a flat profile flagged `schematic` (the roof builder reports the missing input).
- **Access.** A spiral stairway is drawn on the access builder's centreline helix (§7.4, `spiralStairGeometry`): D_i = bottom-course OD + 2 × insulation + 2 × (clearance ?? 50), D_c = D_i + width (entered, else `rules.tank` STAIR WIDTH), radius D_c / 2, turns entered or from the rise/tread rows (`tankSketchStairRules(datasets)` reads STAIR WIDTH / RISE / TREAD; the live panel passes them). With neither turns nor rules the turns are unknown: a straight stand-in on D_i / 2, flagged `schematic`. A ladder stands `SKETCH_LADDER_OFFSET_MM` 300 off the bottom-course OD (drawing offset, not a weighed value).
- **Glyph sizes** (curb angle leg, girder projection, ladder cage) are not in the kernel: sections are designations, so the web sketch draws them at a fixed fraction of the figure and marks them schematic.
- Example (ID 9988, courses 2000 t10 / 2000 t8 / 1500 t6, slope 0.0625): top OD radius 4994 + 6 = 5000, shell 5500, rise 0.0625 × 5000 = 312.5, overall 5812.5; bottom outside radius 4994 + 10 + 50 = 5054.

### 7.10 Tank hosting: nozzles, insulation, coils and dip pipes (`evaluate/tank/hosting.ts`, ADR-0076)

A tank body has no element ids, so the nozzle, insulation and piping builders (§16.6, §16.9) ask `tank/hosting.ts` instead of the element stack. Elevations are measured from the top of the bottom plate (the liquid datum, §7.1).

- **Nozzle host** (`tankNozzleHost(body, elevation)`): elevation > shell height (Σ courses) → the **roof** plate (t = `roof.thickness`, plate form-default); elevation < 0 → the **bottom** sketch plate (t = `bottom.sketchThickness`; a drain or sump nozzle); otherwise the **shell course** whose band holds it (bottom edge inclusive, a seam on the upper course, the top edge on the top course, as `tankRingAt`), t = course t, the cut-out in the course material. No elevation → the bottom course with info `tank.nozzle-elevation-missing` on `nozzles.<i>.elevation`. An `elementId` on a tank nozzle → warning `evaluate.element-unknown` (placed by elevation). The §3 rules are unchanged with that t: neck L = projection + t + inside projection, pad t = t (or the pad rule's fixed t), cut-out −plate-circle(neck OD, t). The neck's note leads with the host (`on shell course 2, t 6: L = projection 200 + t 6 + inside 0 mm`). Manways are nozzle rows (pad, blind, davit as entered). A roof nozzle's cut-out is the circle of the neck OD (the slope's elliptical hole, ×1/cos θ, is ignored: 0.2 % at 1:16). Tank nozzle lines carry no `elementId` placement.
- **Insulation areas** (`tankInsulationAreas(body, t_ins)`): shell Σ π·(D + 2·t_i + 2·t_ins)·h_i; roof grown to R' = Rr + t_ins (Rr = D/2 + t_top, §7.6, so the roof insulation meets the shell insulation's outer face): cone π·R'²·√(1 + slope²), dome 2π·Rd'·(Rd' − √(Rd'² − R'²)) with Rd' = Rd + t_ins, flat π·R'². A cone without a slope or a dome without a usable radius has no roof area: warning `insulation.tank-roof-unsupported` on `insulation.<i>.tankSurfaces` (the shell still counts). t_ins = 0 gives the roof's developed area (§7.6). The bottom is not insulated.
- **Insulation layer on a tank**: covers `layer.tankSurfaces` (`'shell'`, `'roof'`; omitted → both); line and primitives as §16.6, the note lists the shell and roof areas. `elementIds` do not apply (one warning `insulation.element-unknown` on `insulation.<i>.elementIds`). Platforms and the stairway clear Σ t of the layers covering the shell (`tankInsulationThickness`).
- **Heating coils and dip pipes** are piping items (§16.9) unchanged: a helical coil (`coil`, `meanDiameter` inside the tank, `elevation` from the bottom plate places its level range for liquids and test water), a floor serpentine or suction/drain line as a `run` with return bends or elbows, a dip pipe from a roof nozzle as an internal `run`. Internal items displace test water (§8.1). An `elementId` on a tank piping item → warning `evaluate.element-unknown`, no `piping.shell-missing`; the item still counts.

## 8. Buckets, liquids, test water, displacement

```
buckets(line) = line.bucketOverride ?? equipment.settingsOverride.ruleMatrix?[cat] ?? project.ruleMatrix[cat]
               with shop/site flags: tray & shopFitted=false → use 'tray-site' row semantics (fabrication off, shopHydro off)
weight[b] = Σ lines where buckets[b] of finishedKg
operating liquid = Σ liquid specs: partialVolume(level) × density − Σ displacement of items flagged installedDuringTest (× submerged fraction)
test water (shop) = (full inside volume − displacement(items flagged installedDuringTest && shopFitted)) × testWaterDensity
test water (site) = (full inside volume − displacement(items flagged installedDuringTest)) × testWaterDensity
```
Override fields win when set. Exchangers compute shell-side and tube-side separately.

### 8.1 Contract (`buckets/`, ADR-0015)

- **Default matrix.** `DEFAULT_RULE_MATRIX` is the PRD §6 table row for row (bolting shares the nozzle row; coil and piping share the "coils / attached piping" row; `tray-site` is the site-fitted tray row). It is frozen; new projects copy it.
- **Bucket flags of a line** (`resolveBuckets(line, { project, equipment })`): row = `tray-site` for a `tray` line with `shopFitted: false`, else the category. Flags = equipment row override (whole row) ?? project row. A line of any other category with `shopFitted: false` is then taken out of `fabrication` and `shopHydro` (a site-fitted item is neither shop-fabricated nor in the shop test). Finally each flag set in `line.bucketOverride` wins. An absent `shopFitted` means shop-fitted; builders set `false` explicitly for site-fitted items.
- **Sums.** `bucketTotals(lines)` gives the modelled weight per bucket in kg; `weightTriples` (§9) adds allowance.
- **Liquids are line items.** `operatingLiquidLines(liquids, ctx)` and `testWaterLines(hydrotest, ctx)` return `LineItem`s (source `liquid`, category `liquid` / `test-water`) made of a `volume` primitive (+gross volume × density) and, when anything displaces, a second `volume` primitive with qty −1 (displaced volume × density). Their mass, basis and the negative-mass floor come from `geometry/` like every other line. A `waterWeightOverride` gives one `fixed` primitive of that mass per filled test. Ids: `<equipmentId>:liquid:<i>`, `<equipmentId>:test-water:<shop|site>[:<side>]`.
- **Volumes come from the caller.** `ctx.resolveCompartment({ side?, elementId? })` returns `{ fullVolumeM3, levelRangeMm: { min, max }, volumeAtLevelM3(level) }` (vessel partial volumes from `geometry/heads`, exchanger side volumes, §6.6; the bundle displaces through `ctx.displacers` like any item flagged installed during test), or `undefined` → `liquid.compartment-missing` (error, spec skipped). `levelPct` p means level `min + p·(max − min)`. No level → full with `liquid.level-missing` (info); a level outside the range is clamped with `liquid.level-out-of-range` (warning).
- **Displacement.** `ctx.displacers` lists evaluated items with their material volume (`lineDisplacementM3`: geometry `solidVolumeM3`, else `finishedKg / ρ` for rate primitives), flags, optional `elementId`, `side` (default shell) and `levelRangeMm: { from, to }`. Only `installedDuringTest` items displace; the shop test also needs `shopFitted`. A per-element liquid counts only items on that element; a side counts only items on that side. At a level (operating, site fill to a level) an item counts by its submerged fraction `clamp((level − from)/(to − from), 0, 1)`; without a range, or at full fill, it counts whole. Invalid displacers are dropped with `displacement.invalid` (warning).
- **Test water.** Shop line only when `hydrotest.shopFill = 'full'`; site line always, full or to `hydrotest.levelMm` (`siteFill = 'level'`; missing level → full with `hydrotest.level-missing`). Each line carries a bucket override that keeps it to its own hydrotest bucket; the `test-water` rule row still decides whether that bucket is on. Density: `resolveTestWaterDensity` = `hydrotest.densityOverride ?? equipment testWaterDensity ?? project testWaterDensity`.
- **Stored material** (ADR-0084). A silo's operating liquid is its stored bulk material: same compartment, levels, displacement and buckets, `density` = bulk density. With `ctx.storedMaterial` (evaluate/ sets it for `type: 'silo'`) the line label reads `Stored material` instead of `Operating liquid`; a spec `label` names what is stored on any equipment, `Stored material (Cement), whole vessel, 1200 kg/m³, level 10000 mm`. The fill is a flat level (no heap).
- **Exchangers** (`ctx.testSides = ['shell', 'tube']`): one line per side per test, so the BOM shows shell-side and tube-side water (PRD §9.6) and each hydrotest bucket carries both sides full, the conservative test weight. Operating liquids carry `side`; one with neither side nor element goes to `ctx.defaultSide` (shell, info `liquid.side-default`). Side volumes and the bundle's displacement: §6.6.
- **Full level and levels above it** (ADR-0075). A compartment may give `fullLevelMm`: a full fill (no level, `shopFill: 'full'`, `siteFill: 'full'`) then counts each displacer by its submerged fraction at that level instead of whole (a tank: the top of the shell). It may give `maxLevelMm` above `levelRangeMm.max`: a stated `levelMm` (liquid or hydrotest) is accepted up to it (info `liquid.level-above-full` when above `max`) and clamped beyond it; `levelPct` still spans `levelRangeMm`. Vessels and exchangers give neither.
- **Displaced volume.** A displacer's volume is the line's material volume unless the builder sets the item's `displacementM3` (exchanger tubes: outside volume; floating tubesheet: whole disc, §6.6) Every displacing line carries that volume as `EvaluatedLine.displacedM3`, so the UI lists what each item takes out without computing it.

## 9. Allowance

```
pct = equipment.allowanceOverride?[cat]?[maturity] ?? project.allowanceMatrix[cat][maturity]
allowance[b] = Σ lines where buckets[b] of finishedKg × pct(line.category)
total[b] = modelled[b] + allowance[b]
```
Default matrix (fractions) ships in `core/allowance/defaults.ts`: datasheet 0.18, preliminary 0.10, detailed 0.04, vendor-verified 0.01 for all categories except `liquid`/`test-water` (0).

API: `allowancePct(category, maturity, matrix, override?)` reads the cell (a site-fitted tray uses the `tray` category); `weightTriples(lines)` returns `{ modelled, allowance, total }` per bucket in kg from each line's `finishedKg`, `buckets` and `allowancePct`. Nothing is rounded; display rounding is `units/` (§13).

## 10. Expression language (fixed grammar — ADR-0006)

```
expr     := term (('+' | '-') term)*
term     := factor (('*' | '/' ) factor)*
factor   := unary ('^' unary)?
unary    := '-' unary | primary
primary  := NUMBER | IDENT | IDENT '(' args ')' | '(' expr ')'
args     := expr (',' expr)*
IDENT    := input names, PI, and functions: sqrt, min, max, round, abs, floor, ceil, if, and those of §10.1
comparison inside if(): if(a > b, x, y) with operators > >= < <= == !=, joined by and(…), or(…), not(…)
```
- Evaluation is pure, no side effects, max depth 32, division by zero → diagnostic + NaN → line flagged.
- `printer` renders the expression with substituted values for the basis string: `w = D_shell/2 + 50 = 1550`.
- Unicode `×`, `÷`, `−` are accepted as aliases of `*`, `/`, `-` on input and normalised.
- Semantics fixed by ADR-0011: unary minus binds tighter than `^` (`-2^2 = 4`); `a^b^c` needs parentheses; one comparison, only as `if()`'s first argument; comparisons tolerate 1e-9 relative (absolute near 0); `if` evaluates only the taken branch; `round` is half away from zero; `min`/`max` take ≥ 2 arguments, the others 1 (`if` 3); depth counts parentheses, calls and unary minus.
- Errors are `Diagnostic`s, never exceptions: `expr.empty`, `expr.syntax`, `expr.depth`, `expr.unknown-function`, `expr.arity`, `expr.comparison-outside-if`, `expr.if-needs-comparison`, `expr.unknown-identifier` (parse-time when declared names are given, otherwise at evaluation, even in an untaken branch), `expr.non-finite-input`, `expr.division-by-zero`, `expr.domain`, `expr.overflow`. A diagnosed evaluation returns `NaN`; NaN propagates without repeat reports.
- Basis line: `printBasis(name, expr, inputs)` → `w = D_shell/2 + 50 = 3000/2 + 50 = 1550` (expression, substituted, value at 10 significant figures; a step equal to the one before is dropped; negatives substituted in parentheses).
- API (`packages/core/src/expr/`): `tokenize`, `parseExpression(src, { names? })`, `evaluateExpression(src | parsed, inputs)`, `printExpression(expr, { values? })`, `printBasis`, `formatExprNumber`, `EXPR_RESERVED_NAMES`.

### 10.1 Formulas as typed in a spreadsheet (`expr/formula.ts`, ADR-0129)

An engineer types `=Shell ID - 60`; the part stores the expression `Shell_ID - 60`. `formulaToExpression(text, names)` and `expressionToFormula(expression, names)` convert both ways, `names` pairing each input's identifier with the name shown for it.

- Reading: the leading `=` is optional; names match in any case, the longest first, with any white space between their words; functions in any case; `PI()`, `<>`, `=` as a comparison, `;` between arguments and `10%` are understood. Words that name no size are `expr.unknown-identifier` with the words themselves.
- Functions added for it, with a spreadsheet's meaning: `ceiling(x, step)`, `floor(x, step)` (the step is optional: 1), `round`, `roundup`, `rounddown(x, digits)` (digits optional: 0; `roundup` goes away from zero), `int`, `mod` (sign of the divisor), `power`, `sum`, `average`, `sin`, `cos`, `tan` (radians), `asin`, `acos`, `atan`, `radians`, `degrees`; `and`, `or`, `not` inside `if`.
- The added names are not reserved: an input called `sum` is the input unless `(` follows it, so stored parts keep their meaning.

## 11. Basis strings

Every `EvaluatedLine.basis` is a one-line, human-recomputable statement: `<kind> <key dims with units> × t <t> mm, <spec>, ρ <ρ> → <finishedKg> kg[; ordered <orderedKg> kg (blank Ø… / <n> plates)]`. Dataset-sourced lines name the dataset, version and row key, plus the override layer when one changed the row (`describeProvenance`, DATASETS §3): `WN 6" #150, flange.texasflange v1.0.0 row 6|150|WN → 11.8 kg`, `… row 6|150|WN (project override) → 12.4 kg`.

## 12. Determinism and performance

- No `Date.now()`, `Math.random()`, or locale calls inside evaluation; ids are supplied by the caller.
- `evaluateEquipment` must complete in < 50 ms for 300 lines on a 2020 laptop (vitest benchmark with a fixture).
- Results are structurally equal for equal inputs (snapshot tests rely on this).

## 13. Units and display rounding (`units/`, PRD §20, ADR-0012)

Storage and computation are SI as the kernel uses them: lengths and thicknesses in mm, areas m², volumes m³, masses kg, densities kg/m³, mass rates kg/m and kg/m². `units/` is the only place that converts, and only for display and input. NPS, class, schedule and gauge are nominal labels and never convert.

### 13.1 Quantities and display units

| Quantity | Storage | Metric display | Imperial display | Factor (storage per imperial unit) |
| --- | --- | --- | --- | --- |
| `thickness`, `length` | mm | mm | in | 25.4 (exact) |
| `area` | m² | m² | ft² | 0.3048² = 0.09290304 |
| `volume` | m³ | m³ | ft³ | 0.3048³ = 0.028316846592 |
| `density` | kg/m³ | kg/m³ | lb/ft³ | 0.45359237 / 0.3048³ ≈ 16.018463 |
| `linearMass` | kg/m | kg/m | lb/ft | 0.45359237 / 0.3048 ≈ 1.488164 |
| `arealMass` | kg/m² | kg/m² | lb/ft² | 0.45359237 / 0.3048² ≈ 4.882428 |
| `itemMass`, `totalMass` | kg | kg | lb | 0.45359237 (exact) |
| `summaryMass` | kg | t (×1000) | sh tn | 2000 × 0.45359237 = 907.18474 |

All quantities except `linearMass` and `arealMass` are settings `RoundingQuantity` values; those two use the `units/` default rounding only. API: `toDisplay(si, q, system)`, `fromDisplay(v, q, system)`, `unitLabel(q, system)`, `storageUnit(q)`.

### 13.2 Rounding

`roundingStep(q, system, table?)` = `settings.rounding[q][system]` when present, else the default below (steps in the display unit):

| Quantity | Metric | Imperial | Source |
| --- | --- | --- | --- |
| thickness | 0.1 mm | 1/16 in | PRD §20 |
| length | 1 mm | 1/8 in | PRD §20 |
| itemMass | 1 kg | 1 lb | PRD §20 |
| totalMass | 10 kg | 10 lb | PRD §20 (metric); imperial ADR-0012 |
| summaryMass | 0.01 t | 0.01 sh tn | PRD §20 |
| area | 0.01 m² | 0.1 ft² | ADR-0012 |
| volume | 0.001 m³ | 0.01 ft³ | ADR-0012 |
| density | 1 kg/m³ | 0.1 lb/ft³ | ADR-0012 |
| linearMass | 0.01 kg/m | 0.01 lb/ft | ADR-0012 |
| arealMass | 0.1 kg/m² | 0.01 lb/ft² | ADR-0012 |

`roundToStep(v, s)`: n = |v|/s; k = ⌊n + 0.5 + min(8·ε·n, 10⁻⁶)⌋ (halves away from zero; the ε slack makes decimal halves such as 1.005 → 1.01 round as typed); result = sign(v)·k·s, cleaned to the step's decimals, never −0. Non-finite values pass through. Rounding is applied at display/report time only; stored values and evaluation are never rounded.

### 13.3 Display

`display(si, q, system, { rounding?, fractions?, thousands? }) → { value, text, unit }`: convert, round to the step, then write the text with the step's fixed decimals (0.1 → `12.0`, 0.01 → `0.80`) so columns line up. Imperial lengths and thicknesses write binary-fraction steps as reduced fractions (`3/8`, `150 1/2`) unless `fractions: false`. `thousands` groups the whole part (`1,234,570`). Non-finite values show `—`. No `Intl` or locale calls: the same input prints the same text everywhere.

### 13.4 Parse

`parse(text, q, system) → { ok: true, value } | { ok: false, code, message }`, value in SI storage units; never throws.

- A bare number is in the display unit of `q` for `system` (mm or in, …, t or sh tn for summaries). An explicit unit of the same dimension wins (`25 mm` in an imperial project is 25 mm).
- Numbers: optional sign (ASCII or `−`), decimal point, exponent, fraction `3/8`, mixed number `1 1/2` or `1-1/2`, thousands separators (comma, space, no-break or thin space) only in groups of three. A decimal comma (`1,5`) is refused with a message, never guessed.
- Lengths also accept feet-inches: `12' 6 1/2"`, `12'-6 1/2"`, `12 ft 6.5 in`, `5'`.
- Units (case-insensitive, spaces ignored, `²`/`³` or `2`/`3`): length mm, cm, m, in, `"`, ft, `'`; area m², mm², ft², sq ft, in²; volume m³, L, ft³, cu ft; density kg/m³, g/cm³, lb/ft³, pcf; kg/m, lb/ft, plf; kg/m², lb/ft², psf; mass kg, t, tonne(s), lb, lbs, sh tn, short ton(s).
- Error codes: `empty`, `syntax`, `unit` (unknown or wrong dimension), `ambiguous-unit` (`ton`, `tons`, `gal`).

Property (tested): for every quantity, system and option set, `parse(display(x).text)` lands within half a step of `x` in the display unit.

## 14. Materials (`materials/`, PRD §14, ADR-0014)

Materials are family → spec × form. A **family** (carbon steel, 316 type, titanium…) groups the MTO and the rate card and carries the default density; a **spec** (`MaterialSpec`, DATA-MODEL §1) has one product form and may carry its own density. Families come from the `materials` dataset (already override-layered by `datasets/`) and are not part of the persisted project; specs come from three layers.

### 14.1 Library

`createMaterialLibrary({ families, builtin, library, project, datasetVersion, source })`:

- Families: `{ id, name, density?, aliases?, provenance? }` (`MaterialFamilySchema`), density in kg/m³. A family may have no density (nickel alloys, PRD §14 "per spec"); its specs then need their own. Duplicate id → first kept, `material.duplicate-family` warning.
- Specs layer `builtin ← library ← project` by id: a higher layer replaces a lower one (that is how a user overrides a built-in's density; reset = delete the copy) and keeps the built-in's listing position; a duplicate inside one layer keeps the first (`material.duplicate-spec`). A spec naming an unknown family is kept (`material.family-unknown`). Packs carry no specs.
- Provenance per spec: `{ layer, rowId: spec id }`, plus `datasetVersion`/`source` for built-ins. Family rows use their own `provenance`, else `{ layer: 'builtin', rowId: 'family:<id>', datasetVersion, source }`.
- `listFamilies`, `listSpecs({ familyId?, form? })` (the three-click picker), `specById`, `familyById`.
- `materialCatalogFromDataset(index)` (ADR-0026) reads the `materials` dataset (oet-datasets layout: rows keyed by `id`, `kind` `family` | `spec`, `name`, `familyId`, `form`, `density` kg/m³ or empty, `aliases` "; "-separated) into `{ families, builtin, datasetVersion, source: 'materials' }` in file (display) order. A row with another kind, a spec without `familyId` or with a form outside `MATERIAL_FORMS`, or a non-positive density is left out with a `material.dataset-row-invalid` warning. No `materials` dataset → empty catalogue. `createEvaluationContext` uses it when `env.materials` is omitted.
- `withMaterialOverrides(catalog, layers)` (ADR-0123) applies dataset overrides of `materials` rows (`name`, `density`, `aliases`): a changed family names the layer in its provenance; a changed built-in spec becomes a spec of that layer, unless the user has a spec with that id there. A row with a new key adds a family (`kind` `family`) or a spec (`kind` `spec`, `familyId`, `form`) in its layer; one without a name, or a spec without a family and a known form, is skipped (ADR-0124). `createEvaluationContext` always applies it.

### 14.2 Names, aliases, equivalents

`normalizeMaterialName`: NFKC, upper case, remove whitespace, `-` and the Unicode hyphens/dashes/minus, `_`, `.`; everything else (e.g. `/`) is kept. `SA-516 Gr.70` and `sa516 gr 70` are the same name; `SA-516-70` is a different one unless listed as an alias.

A reference (`ref`) is looked up for a requested form in this order:

1. **Exact id** → that spec, as given. A different form is used anyway with `material.form-mismatch` (an id is a deliberate pick).
2. **Spec name** (normalised id, name or alias): candidates of the requested form; if none and all candidates are in one family, that family's specs of the form (**equivalent**, `material.equivalent` info: `F316L` asked for a pipe → `SA-312 TP316L`); else all candidates with `material.form-mismatch`.
3. **Family name** (normalised id, name or alias, e.g. `CS`, `SS316L`): the family's specs of the form; if none, all its specs with `material.form-mismatch`.

Ties among candidates: the **effective form-default** for that form if it is a candidate (so `CS` means the project's chosen carbon-steel plate), else the only one, else the highest layer (project > library > builtin), else the first in listing order with a `material.ambiguous` warning naming the tied ids.

### 14.3 Resolution order and density

`resolveMaterial(library, { ref?, form?, sourceId?, path? }, { project: formDefaults, equipment?: formDefaultsOverride })` → `{ material?, diagnostics }`:

```
spec = lookup(item ref)                         via 'item'
     ?? lookup(equipment.formDefaultsOverride[form])  via 'equipment'
     ?? lookup(project.settings.formDefaults[form])   via 'project'
density (kg/m³) = spec.density ?? family.density
```

- Unknown item ref → `material.unknown` warning, falls back to the default (the basis string then names the default spec). Unknown equipment default → `material.default-unknown` warning, falls back to the project's. Unknown project default → `material.default-unknown` **error** and no material. Default diagnostics appear only when the default is used.
- No density on spec or family → `material.density-missing` error, material without density; geometry then reports `geometry.density-missing` and weighs 0. Unknown family with a spec density → `material.family-unknown` warning.
- Without a `form` (rate primitives carrying a spec for the MTO) the spec's own form is used and defaults are not consulted.
- Diagnostics carry the request's `sourceId`; their `path` is the request's `path` for the item ref and `formDefaultsOverride.<form>` / `formDefaults.<form>` for defaults.
- `ResolvedMaterial`: `specId`, `specName` (printed in the basis, §11), `familyId`, `familyName?`, `form` (asked; MTO groups family × form), `specForm`, `densityKgM3?`, `densityFrom`, `via`, `matchedBy` (`id` | `alias` | `family` | `equivalent`), `layer`, `provenance` (spec row, then family row when it gave the density).
- `createMaterialResolver(library, defaults)` memoises by (form, ref) for one equipment; `effectiveFormDefaults` merges equipment over project.

### 14.4 Primitives

`primitiveMaterialRequest(p)` asks for `p.materialSpecId` as `p.form ?? defaultFormForKind(p.kind, p.params)`: plate kinds, `cylinder`, `cone`, `sphere-zone`, `annulus`, `head`, `helicoid`, `bar` → plate; `pipe`, `torus` → pipe; `tube` → tube; `section` → section; `revolve`/`extrude` → forging when solid (no `t`), plate when thin-walled; `fixed`/`area`/`volume` → none (no density needed). `materialGeometryContext(material)` supplies `densityKgM3` and `specLabel` to `primitiveGeometry` (§1.1).

### 14.5 Item materials

An element, plate or lining names its own spec (`materialSpecId`); a nozzle names one per form (`materialOverride`).

### 14.6 One main material (`materials/matching.ts`, ADR-0117)

`matchingSpec(specs, spec, form)` is the spec of another product form that goes with `spec`: `spec` itself when that is its form; else, among its family's specs of the form, the one of the same normalised name (Monel 400), else the first sharing a grade number (`SA-387 Gr.22` → `SA-182 F22`; the standard's own number does not count; duplex UNS 31803/32205 pairs with F51, 32750 with F53), else the only one there is, else `undefined`.

`mainMaterialDefaults(specs, plate, current)` → `{ defaults, missing }` over the forms forging, pipe, fitting and bolting: a form whose `current` default is of the plate's family is left out of both; otherwise it gets the matching spec or is listed as missing. Tube, casting and section are never set. The app calls it; evaluation never changes a material by itself.

A part instance with `materialSpecId` gives each of its primitives without an own spec the one matching that primitive's form; a form without a match uses the form-defaults. An unknown id: `material.unknown` warning, form-defaults used.

`material.default-differs` (warning, once per equipment): the equipment sets its own plate, and flanges, pipe or fittings of its nozzles or piping still resolve through the project's defaults to another family. A form the equipment sets itself is a choice and is not reported.

## 15. Parts (`parts/`, PRD §12, ADR-0017)

A part (DATA-MODEL §6) is a named list of primitives whose params are numbers, labels or expressions (§10) over the part's declared inputs. `parts/` compiles a part once, resolves its inputs for one use, and expands it to numeric primitives that `geometry/` evaluates (ARCHITECTURE §3 step 4). Nothing throws; problems are `Diagnostic`s.

### 15.1 Compile and validate (save time)

`compilePart(part, { tables? })` → `CompiledPart { part, tables, params, issues }`; `validatePart(part)` returns the issues as Diagnostics (`sourceId` = part id, part-relative `path`); `parsePart(unknown)` runs `PartSchema`, then `validatePart`, and refuses the part when any diagnostic is an error (`part.invalid` for schema problems).

- **Input names** must not be reserved by the expression language (`EXPR_RESERVED_NAMES`: functions, `if`, `PI`) → `part.input-reserved`.
- **Expression params** are parsed with `parseExpression(src, { names: inputs })`, so a typo is an `expr.unknown-identifier` at save time, path `primitives.<i>.params.<name>` (point coordinates `…params.profile.<point>.<axis>`).
- **Expression qty** (schema v2, ADR-0024): a part primitive's `qty` may be text, parsed the same way; a problem is at `primitives.<i>.qty`.
- **Label params** `basis`, `schedule`, `designation`, `shape`, `type` are always verbatim (`LABEL_PARAMS`); a `designation` that is the name of one of the part's section inputs is replaced by the section chosen for it (§15.3). `nps` is verbatim too unless its text parses as an expression that names at least one declared input (`NPS` bound to `nozzle.NPS`); `"1 1/2"`, `"6"` and a name that is not an input stay labels.
- **Primitive ids** are unique within the part (derived ids must be) → `part.primitive-duplicate-id`.
- **Lookup tables drive inputs.** A table's `keyInput` and every value name must be declared inputs (`part.table-key-unknown`, `part.table-value-unknown`); table names are unique (`part.table-duplicate-name`); two tables may not drive the same input (`part.table-conflict`, the later is ignored); tables whose key inputs depend on each other (including a table driving its own key) are a `part.table-cycle` and ignored. Chains are fine and are ordered by dependency, not by list order.
- **Pack tables** passed in `tables` (name → `{ table, packId, packVersion }`) replace the part's table of the same name. A replacement keyed on something that is not an input of the part is refused (`part.pack-table-incompatible`, the part's own table stays); its value names that are not inputs are dropped with a `part.table-value-unknown` warning.

### 15.2 Lookup

`lookupTableRow(table, key)`: `step` → the row with the largest key ≤ key (above the last row, the last row; a key above the table's `upTo`, the largest size it is meant for, adds the warning `part.table-above-range`, ADR-0145; below the first row, the first row with `belowRange`); `exact` → the row whose key equals key. Keys compare with the expression tolerance (1e-9 relative, absolute near 0), so float noise never skips a row. A non-finite key never matches.

### 15.3 Input resolution

`resolvePartInputs(compiled, inputValues, bindings)` gives each input a value and a source, by precedence:

```
entered (PartInstance.inputValues)  >  formula (§15.9)  >  selected (built-in supports: chosen for the load, §4.2)  >  table (a table driving it, keyed on another input)
  >  binding (caller-supplied value of shell.ID/OD/t, body.length, element.*, nozzle.NPS, equipment.emptyKg/operatingKg)
  >  default
```

- **Steel sections** (schema v4, ADR-0121): each `part.sections` entry resolves to a designation, picked on the instance (`PartInstance.sections`) > table row (`rows[].sections`) > default. A section name may not be an input name (`part.section-name`); a picked name the part does not have is ignored (`part.section-unknown`).
- Tables run in dependency order after entered/binding/default values are set, so a key input may itself come from a table.
- No row in an `exact` table → `part.table-no-match` error; a `step` key below the first row → `part.table-below-range` warning and the first row; a matched row without a value for a driven input → `part.table-value-missing` warning. In each case the input keeps its lower-precedence value.
- A declared binding with no value in `bindings` falls back to the default with `part.binding-missing` (warning), unless a table supplied the value. Entered names that are not inputs → `part.input-unknown` (warning, ignored).
- Values are in the input's own unit (mm, kg, count, deg, none); nothing is converted. Bindings to `equipment.*Kg` need the caller to evaluate the equipment first (a second pass in `evaluate/`).

### 15.4 Expansion

`expandPart(part | compiled, { qty, inputValues? }, { idPrefix, bindings? })` → `{ partId, partVersion, inputs, primitives, basis, provenance, diagnostics }`:

- Every expression param (and point coordinate) is evaluated over the resolved inputs and replaced by its number; numbers and labels are copied. A failed expression is reported on the derived primitive (`sourceId` `<idPrefix>:<primitive id>`, `path` `params.<name>`) with its `expr.*` code, and the param keeps its text, so `geometry/` reports it `geometry.param-unresolved` and the primitive weighs 0. Compile issues are reported the same way (part-level ones on `idPrefix` with the part-relative path).
- Primitive ids become `<idPrefix>:<id>`; `qty` = primitive qty × instance qty (a hole stays negative); material, form, note and image are carried over. An expression qty (ADR-0024) is evaluated over the resolved inputs first (basis line `chair.qty = n_chairs = 8`); one that fails is an error on the derived primitive (path `qty`) and the primitive gets qty 0.
- **Basis lines** (KERNEL §11), inputs first, then one per expression in primitive order: `D = 3000 mm (shell.OD)`, `h_web = 450 mm (table saddle_dims, D = 3000 → row 2800)`, `h_web = 600 mm (table saddle_dims from pack acme-supports v1.2.0, D = 3000 → row 0)`, `web.w = 0.3*D = 0.3*3000 = 900` (the §10 printer's steps, an unchanged step dropped).
- **Provenance**: `{ source: 'part <id>', datasetVersion: <part version> }`, plus `{ source: 'pack <id>', datasetVersion, layer: 'pack', rowId: '<table>|<row key>' }` per pack table row used.
- `partLineItem(part | compiled, instance, { id, source, sourceId, label?, flags?, bucketOverride?, bindings? })` wraps the expansion in a `LineItem` with the part's category, label `<name>` or `<name> × <qty>`, and returns the expansion beside it.

### 15.5 Library and scopes

`createPartLibrary({ builtin, packs, library, project })` layers parts `builtin ← pack ← library ← project` (ARCHITECTURE §6 order); the supplying layer decides precedence, `Part.scope` is informational.

- The same id + version in a higher layer shadows the lower one (`replaces` lists them): a user edit of a built-in; reset = delete the copy. A duplicate inside one layer: the later one wins with `part.duplicate`.
- Pack tables are collected by name; when two packs define one, the later pack wins with `pack.duplicate-table`.
- `findPart(lib, partId, partVersion, { sourceId? })` returns the pinned version compiled with the pack tables (cached per library). A missing version uses the highest available version of that id with `part.version-substituted` (warning naming both; none for a newer built-in with the same first version number, whose weights are the same); an unknown id is `part.not-found` (error). Issued revisions are unaffected because snapshots carry the parts they used (DATA-MODEL §7).
- `compareSemver` orders versions by semver precedence (pre-release before release, build metadata ignored); `partVersions(lib, id)` ascending; `listParts(lib, { layer? })` the latest version of each id in first-appearance order; `promotePart(part, scope)` returns a copy with the new scope (project → library).

### 15.6 Packs

`loadPack(unknown)` validates `PackSchema`, then every part (`validatePart`, paths `parts.<i>.…`), then duplicate part id + version (`pack.duplicate-part`) and duplicate table names (`pack.duplicate-table`). Any error refuses the pack (`pack.invalid` for schema problems), so a broken pack never reaches the library; diagnostics carry the pack id. Projection table and pad rule are validated by the schema and used by the nozzle builder. An optional `license` string is kept as given (ADR-0053). The web app installs packs in the browser (one version per id) and a project uses one by listing it in `scoped.packs`; see ADR-0053.

### 15.7 Lookup tables as CSV (ADR-0051)

`lookupTableFromCsv(text, { name, mode, keyInput?, keyColumn?, columns?, sourceId? })` reads one lookup table from CSV text; for the tables of a company standard file shipped as CSV (`oet-datasets` `packs/<id>/<table>.csv`). `readCsv(text)` gives `{ delimiter, records: { line, cells }[] }`.

- **Text.** Delimiter detected from the first record line: tab if it has one, else semicolon when semicolons outnumber commas, else comma (outside quotes). RFC 4180 quoting (delimiter, line breaks and `""` inside quotes). A UTF-8 BOM, blank lines and lines starting with `#` are skipped; line numbers are kept for diagnostics.
- **Numbers** (`parseCsvNumber`): plain decimals and exponents; thousands separators only in groups of three (`1,234.5`, `1 234`); semicolon files take a decimal comma (`12,5`, `1.234,5`). Anything else is not a number. Values are taken in the inputs' own units; nothing is converted.
- **Layout.** The first record is the header. The key column is `keyColumn`, else the column whose header is `keyInput`, else the first; the table is keyed on `keyInput` (default: that header). Every other column is a value name: `columns[i]` renames (`null` skips) column `i`, else its header without a trailing unit in brackets (`OD (mm)` → `OD`).
- **Rows.** Blank cell = no value for that row. Warnings (path `csv.<line>.<column>`): `table.csv-header` (a value header that is not an identifier; skipped), `table.csv-duplicate-column` (a repeated name or the key name; the later column skipped), `table.csv-key` (key not a number; row skipped), `table.csv-duplicate-key` (row skipped), `table.csv-value` (value not a number; cell left blank), `table.csv-extra-cells`. Rows are sorted ascending by key (`table.csv-sorted`, info). Errors refuse the table (`ok: false`): `table.csv-name` (name not an identifier), `table.csv-empty` (no header), `table.csv-header` on the key column with no `keyInput`, `table.csv-no-rows`. Whether the key and value names are inputs of a part is `compilePart`'s check (§15.1), not the reader's.
- `lookupTableToCsv(table)` writes `keyInput` then value names in order of first use (`lookupTableValueNames`), comma-separated, shortest round-trip number text, blank for a missing value; reading it back gives the same table.

### 15.8 Own support sizes (ADR-0123)

A `SizeTable` `{ id, table, whole, rows, upTo?, note? }` holds the engineer's own sizes for one named lookup table of a part (`saddle_sizes`, `leg_sizes`, `lug_sizes`, `skirt_sizes`). They come from `env.sizeTables` (all projects) and `scoped.sizeTables` (this project) and apply in that order, over the part's own or a pack's table:

- **`whole: false`**: each row changes only the values and sections it names in the row with the same key. If the table no longer has that key, the row is added there and takes its other values from the row below it.
- **`whole: true`** (a company table): the rows are the table. A later layer may still change single values in it. A value the row leaves out is a blank cell: it comes from the table underneath, on the row that serves the same key, is not the engineer's own, and still follows the load (ADR-0124). `upTo` is the largest key the table is meant for; above it the last row is used with `part.table-above-range` (warning).
- Every such value is the engineer's own (`ResolvedPartInput.table.own`, `PartUseResult.inputs[].own`: `library` | `project`). It ranks below a value typed on the support and **above what the load asks for** (§4.2); values that are not own still follow the load. When a whole table leaves nothing for the load to choose, the check reads `company`. A company skirt table is looked up with the bolt size chosen for weight and wind.
- Basis: `t_p = 16 mm (table saddle_sizes, D = 3232 → row 3048.001, own size, this project)`; the line's provenance gets `{ source: 'own sizes', layer, rowId: '<table>|<key>' }`.
- Names a part does not have are ignored with `part.table-value-unknown` (warning).

### 15.9 Named sizes, parts inside parts, inches (ADR-0131)

- **Shown name.** `PartInput.label` is the name the engineer sees (`Shell ID` for `Shell_ID`); it is copied to `PartUseResult.inputs[].label` and used in basis lines. Expressions use `name`.
- **A size worked out from others.** `PartInput.formula` is an expression over the part's inputs. Formulas run after tables and bindings, each after the ones it uses; a value typed on the use still wins and `auto` then holds the formula's. A formula that needs itself is `part.formula-cycle`, a table keyed on a formula is `part.formula-key` (both errors at save time). Basis: `Deck = 2340 mm (Shell ID - 60 = 2400 - 60)`.
- **Parts inside parts.** `Part.parts[]` holds copies of whole parts: `{ id, qty, note?, inputValues?, sections?, part }`. `qty` and `inputValues` may be expressions over the outer part's inputs. The inner part expands with the same bindings, so it follows the same vessel; its primitives get ids `<idPrefix>:<piece id>:<primitive id>`, quantities multiply, basis lines start with the piece's note or part name, and its provenance and diagnostics join the outer part's. A compile problem inside is reported at `parts.<i>.part.…`. At most `MAX_PART_DEPTH` (6) levels, else `part.nested-too-deep`. `bindingsRead(compiled, inputValues?)` lists the vessel sizes a use reads, inside parts included; the second pass of §16.3 uses it.
- **Inches.** Stored numbers are always SI. With `Part.lengthUnit: 'in'` every expression sees mm inputs in inches and kg inputs in pounds, and its result converts back by what it sets: lengths × 25.4, `kg` × 0.45359237, `kgPerM`, `kgPerM2`, `kgPerM3`, `areaM2`, `volumeM3` by the factors of §13.1; counts, angles and NPS stay. Basis: `deck.d = Shell ID - 2 = 96 - 2 = 94 = 2387.6`.
- **`PartPrimitive.shape`** says which shape of the sheet a piece was entered as. It never affects a weight and is left out of the expansion. Basis lines call such a piece by its note: `Deck plate: d = Shell ID - 60 = 2400 - 60 = 2340`.

### 15.10 Formulas typed on a use (`parts/typedFormulas.ts`, ADR-0133)

`PartInstance.inputFormulas` holds a formula for an input, over the part's other inputs and the vessel sizes in `VESSEL_INPUTS` (`Shell_ID`, `TL_to_TL` …), also when the part itself does not use them. It ranks as a typed value: the input's source is `formula` and `auto` holds what it would be otherwise. One that does not parse, has an unknown name or needs itself is an error on the use, and the automatic value stays in use. With `inputFormulaUnit: 'in'` these formulas see inches and pounds, whatever unit the part's own formulas are in.

## 16. Evaluation pipeline (`evaluate/`, ARCHITECTURE §3, ADR-0018)

`createEvaluationContext(project, env)` builds the per-project libraries once; `evaluateEquipment(ctx, equipment)` runs the pipeline for one equipment (the UI passes the edited copy of the open equipment); `evaluateProject(project, env)` does both for every equipment and rolls up. Pure, deterministic (two runs are deep-equal), never throws: every problem is a `Diagnostic` on the result.

### 16.1 Inputs and settings

- `env` (all optional): `datasets` (a loaded `DatasetIndex`), `datasetOverrides.pack` / `.library`, `materials` (families + built-in and library specs, KERNEL §14; omitted → families and built-in specs from the `materials` dataset in `datasets`, `materialCatalogFromDataset`, ADR-0026), `parts.builtin` / `.library`, the user's own support sizes `sizeTables` (§15.8), installed `packs`, and `builders` that replace or add to `DEFAULT_BUILDERS`. The project supplies its own layer of each: `scoped.specs`, `scoped.parts`, `scoped.datasetOverrides`, `scoped.sizeTables`; of the installed packs only those `scoped.packs` references are used (`evaluate.pack-missing` when one is not installed, `evaluate.pack-version-mismatch` when another version is).
- `resolveSettings(project.settings, equipment.settingsOverride)`: each set field replaces the project's; the rule matrix is overridden row by row. Allowance cells and form-defaults have their own override fields and are applied where they are read (§9, §14).
- Context diagnostics (material and part catalogue, packs, rejected dataset overrides) belong to the project and are reported once, in `ProjectResult.diagnostics`, not on each equipment.

### 16.2 Builders

Sections in pipeline and BOM order: `body`, `nozzles`, `supports`, `internals`, `piping`, `platforms`, `insulation`, `lining`, `attachments`. A `Builder(ctx: { equipment, settings, datasets })` returns `{ items, diagnostics, compartments?, testSides?, bundleLineIds? }`; an item is a finished `LineItem` or a `PartRef` (part instance + line id, source, sourceId, equipment-relative path, label, flags, bucket override, extra bindings) that evaluate/ expands (step 4), plus where it sits (`elementId`, `side`, `levelRangeMm`, and `displacementM3` when it displaces other than its material volume) for displacement. Only the body builder supplies `compartments` (inside volumes, §8.1), `testSides` and, for exchangers, `bundleLineIds` (§6.6). A builder that throws is an `evaluate.builder-failed` error and its rows are skipped. A finished line may carry `provenance` by primitive id (dataset rows the builder looked up: flange, bolting, preset weights); evaluate/ appends them to that primitive's basis and to the line's provenance, like geometry's own dataset rows.

`DEFAULT_BUILDERS` (M1.10, extended by ADR-0022 — the element-stack body, nozzles and insulation are in §16.6 — and ADR-0027 — internals and platforms, §16.7):

| Section | Builds | Line id |
| --- | --- | --- |
| `body` | vessel/exchanger elements (§16.6), then vessel jackets (§16.12); custom body: one `fixed` line per bucket given in `lump`, category `loose`, bucket override = only that bucket (lump weights are per-bucket totals, not additive) | `<elementId>:element`, `<equipmentId>:lump:<bucket>` |
| `nozzles` | §16.6 | `<rowId>:nozzle`, `<rowId>:bolting` |
| `supports` | each item's part instance | `<itemId>:part` |
| `internals` | trays, packing, demisters (§16.7); items of kind `part`, with the item's `shopFitted` / `installedDuringTest` flags | `<itemId>:trays`, `:rings`, `:packing`, `:support-grid`, `:demister`, `:part` |
| `piping` | coils, limpets and runs with fittings (§16.9) | `<itemId>:coil`, `<itemId>:fluid`, `<itemId>:piping` |
| `platforms` | §16.7 | `<itemId>:platform`, `<itemId>:clips` |
| `insulation` | §16.6 | `<layerId>:insulation` |
| `lining` | §16.10 | `<layerId>:lining` |
| `attachments` | part instance, or loose weight: `fixed` line, category `loose`; `bucket: 'empty'` adds `bucketOverride { empty: true }`, `operating` follows the `loose` row | `<itemId>:part`, `<itemId>:loose` |

Everything else waits for its builder (exchanger baffles M5, tank M6): rows of a section without a builder, girth flanges (`element.unsupported`), the exchanger baffles and the tank body are reported once per section as `evaluate.builder-missing` (warning, path = section) with a count, so a partial weight never looks complete.

### 16.3 Part expansion and bindings

Per `PartRef`: `findPart` (diagnostic paths `<path>.partId` / `.partVersion`); an unknown part gives no line. Bindings: `shell.ID/OD/t` from the first `shell` element of a vessel or exchanger (ID basis: OD = d + 2t; OD basis: ID = d − 2t) or, for tanks, the tank diameter and the first course thickness; `body.length`, from the first to the last head tangent line (`TL to TL`), without two heads the length of the stack less its skirts, for tanks the height of the courses; `element.ID/OD/t` from the instance's `elementId` (unknown element → `evaluate.element-unknown`, defaults used); `insulation.t` (the thickest on the body, 0 without any), `tubes.length`, `trays.count` (all trays together) and `trays.spacing` (the widest), `skirt.OD` and `skirt.length` of the first skirt, each absent when the equipment has no such thing (`equipmentBindings`, ADR-0133); then the builder's own (`nozzle.NPS`). An instance with `nozzleId` reads `nozzle.NPS` and `nozzle.cls` of that row, and takes its level when it has none of its own; a row that is gone is `evaluate.nozzle-unknown` (warning, defaults used). A part with an input bound to `equipment.emptyKg` / `equipment.operatingKg` and no entered value, also in a part inside it (§15.9), is expanded in a **second pass** with the first pass's totals (modelled + allowance) of the empty and operating buckets, all other lines and the liquids included; its line keeps its position in the list.

### 16.4 Lines, buckets, liquids, allowance

- Each primitive: material by `primitiveMaterialRequest` (skipped for rate kinds with no spec), geometry with the material density and the dataset resolvers (§1.1, §14.4). Line mass by `sumLineMass` (§1).
- `EvaluatedLine`: `finishedKg`; `areaM2` = Σ signed primitive areas, `volumeM3` = Σ material volume of density primitives + Σ `volumeM3 × qty` of `volume` primitives (a liquid line's net liquid volume), both floored at 0 and omitted when no primitive has one (a solid `volume` counts as material volume, not liquid); `orderedKg` = Σ (primitive `orderedKg` ?? `finishedKg`), set only when some primitive has an ordered mass (heads, ADR-0022), floored at 0. `provenance`: the part (and pack rows), then each dataset row once. `buckets` by `resolveBuckets` (§8.1) with the project matrix and the equipment's row overrides; `allowancePct` by `allowancePct` (§9) with the equipment maturity and cell overrides.
- **Basis** (§11): a one-primitive line is the primitive's basis; otherwise `<local id>: <primitive basis>; … ⇒ <line kg> kg`, where the local id is the primitive id without the `<lineId>:` prefix. A primitive whose value came from a dataset row appends `[<describeProvenance>]`, e.g. `[pipe.b36 v1.0.0 row 6|40 (project override)]`. The part's input and expression lines go to `EquipmentResult.parts[].basis` (the PDF appendix, PRD §19.7).
- **Liquids and test water** (§8): only when the body builder supplied `compartments`. Displacers are the evaluated item lines flagged `installedDuringTest` (material volume from geometry, else `finishedKg / ρ` of the first resolved material), with the builder's placement. A custom body has none (its lump carries them); liquids entered on it, or on a body without a volume model, give `evaluate.volume-missing` (path `liquids`), and so does the hydrotest of a body without a volume model (path `hydrotest`) unless `waterWeightOverride` is set. Test water density: `resolveTestWaterDensity` with the equipment override.
- `weights = weightTriples(lines)` (§9), per unit.
- **Maturity warnings** (PRD §7, `maturity.mismatch`): at `detailed` or `vendor-verified`, a vessel, exchanger or tank with no nozzles, and a vessel or exchanger with no supports.
- Diagnostic order: builder and maturity diagnostics, then per line in line order (part lookup, expansion, material, geometry, line mass), then liquids.

### 16.5 Results

- `EquipmentResult` (DATA-MODEL §5): `equipmentId`, `lines` (builder order, then liquids and test water), `weights`, `diagnostics`, `primitives` (every primitive: signed measures × qty, the material `{ specId, specName, familyId, form }` for the MTO, basis) and `parts` (per expanded instance: version, layer, inputs `{ name, value, unit, source }`, basis lines).
- `EquipmentEvaluation.resolved` is what a snapshot freezes besides the inputs (DATA-MODEL §7): the project `settings`, the `parts` versions expanded (first-use order), `datasetRows` (`used()`) and `datasetVersions` (`usedVersions()`).
- `ProjectResult`: `equipment` (one evaluation each, project order), `totals` (Σ weights × `qty`), `subCategories` (Σ × qty per sub-category in `order`; an unknown id follows with `evaluate.subcategory-unknown`), `softItems` (datasheet/preliminary equipment by fabrication total × qty, heaviest first, PRD §7) and the project `diagnostics`.
- `PrimitiveResult.orderedKg` (× qty) is set where the primitive has an ordered mass (ADR-0022).
- `EquipmentResult.bundle` (exchangers, §6.6): `{ modelled, allowance, total, lineIds }` of the bundle lines, per unit; not rolled up into the project totals.
- `EvaluatedLine.position` and `EquipmentResult.cg` (§16.14, ADR-0111): where each line's mass sits and the centre of gravity of each bucket, per unit. Custom bodies have no CG.
- Performance (§12): libraries are built once per project, compiled parts and materials are memoised; a 300-line equipment of parts and loose weights evaluates in about 4–5 ms in Node (M1.13 fixture `test/fixtures/bench.ts`: 75 saddle-like parts, 75 plates, 75 dataset pipes, 75 loose weights; `test/bench/evaluate-budget.test.ts` fails `pnpm check` when the median of 15 runs reaches 50 ms; `pnpm bench` prints the timings).

### 16.6 Element-stack, nozzle and insulation builders (ADR-0022)

The vessel path of `drum-horizontal-cs` (TESTING §2). Builders emit primitives with category tags and never weigh; geometry/ weighs with the material evaluate/ resolves. Diagnostic paths are equipment-relative.

**Body (`elementStackBodyBuilder`, the default `body`).** Vessel and exchanger elements, in stack order, one line `<elementId>:element` each (source `elements`, category `pressure`; a skirt is `support`), placed on its element; material `element.materialSpecId`, else the `plate` form-default.

| Element | Primitive | Params |
| --- | --- | --- |
| `shell`, `spool`, cylindrical `skirt` | `cylinder` (`:shell`) | d, basis, t, L = length |
| `cone`, conical `skirt` (`diameter2` ≠ `diameter`) | `cone` (`:cone`) | d1 = diameter, d2 = diameter2, basis, t, h = length |
| `head-hemi`/`-ellip`/`-tori`/`-flat` | solid `volume` (`:head`) | `headGeometry` with the project plate series: volumeM3 = `solidVolumeM3` (dish + straight flange), areaM2 = mid area, orderedVolumeM3 = `blankSolidVolumeM3`; note = head, mid area and blank. Head diagnostics are reported on the element (`body.elements.<i>.<field>`); an invalid head weighs 0. |
| `sphere-shell` | `sphere-zone` (`:sphere`) | R = (ID + t)/2, z from −R to R (A = 4πR²); liquid volume when it is the only element inside the envelope (§2.2), else `element.volume-unsupported` (info) |
| `girth-flange` | none | `element.unsupported` warning (no geometry rule; use a custom part) |

Elements are additive along the axis: a head's straight flange is its own cylinder, so a shell between tangent lines whose heads have straight flanges is entered as TL–TL − 2·sf. Compartments (vessels only): the elements inside the envelope (all but skirts and girth flanges) as a `vesselCompartment` stack (§2.1: horizontal cones concentric, mid-stack heads dividers, ADR-0099); `geometry.stack-invalid` and `geometry.stack-divider` are reported on the element. A query with `elementId` uses that element alone (levels from its own bottom); `side: 'tube'` has none. A sphere shell alone is its own compartment (§2.2). Without a whole-vessel compartment (no elements, a sphere shell with other elements, stack error) the builder supplies none and evaluate/ reports `evaluate.volume-missing`. Exchanger bodies get their element lines, the TEMA checks of §6.1 (`temaDiagnostics`), the tubes and tubesheets of §6.5, the bundle hardware lines of §6.3, no compartment, and the baffles stay `evaluate.builder-missing` on `body.baffles` (M5); tank bodies go to `tankBodyBuilder` (§7.1); custom bodies give the lump lines. A vessel body with `sphere` also gets the sphere columns and bracing lines (§4.1). A hairpin with a vessel body gets no stack compartment: its sides come from its piping runs (§16.13).

**Head blanks.** Each head element's blank factors come from `heads.blank` row `<head type>` (`headBlankFromDatasets`: numeric `thinningPct`, `ellipFactor`, `toriDivisor`, `toriKnuckleFactor`, `extraMm`; an empty cell keeps the default), and the row's provenance is appended to the head primitive's basis. No dataset or row → `DEFAULT_HEAD_BLANK`, without a diagnostic (§2.1, ADR-0026). Insulation areas do not depend on the blank.

**Nozzles (`createNozzleBuilder({ flangeCatalogue })`, default `nozzleBuilder` with `flange.texasflange`).** Per row, line `<rowId>:nozzle` (category `categoryOverride ?? 'nozzle'`, label `N1 6" #150 WN × 2`), every primitive × row qty:

- `:neck` `pipe(nps, schedule, L)`, L = (row projection ?? projection table: first row with nps ≤ maxNps, above the last the last) + t of the element it sits on + insideProjection. No neck for `LWN` (the catalogue weight includes the forged neck; `nozzle.lwn-neck` info).
- `:flange` `fixed` = `flange(catalogue, nps, cls, flangeType).massKg` unless `none`; `:blind` = the `BL` row (`BL-B` for a `WN-B` flange) when `blind`. Form `forging`, spec `materialOverride.flange`.
- `:pad` `annulus(od = pad.od ?? padRule.odFactor × neck OD, id = neck OD, t = pad.thickness ?? (fixed ? padRule.fixedMm : element t))` unless `pad: false`; spec `materialOverride.pad`.
- `:davit` `fixed` = `preset('davit', nps).massKg` when `davit`.
- `:cutout` `plate-circle(neck OD, element t)`, qty −row qty, in the element's material, when `cutoutDeduction`.
- Bolting, only when a blind is fitted (the joint the vessel supplier closes): line `<rowId>:bolting`, category `bolting`, `:studs` (count·qty) and `:nuts` (2·count·qty) from `bolting(nps, cls)`, the B16.5 table to NPS 24 and above it the B16.47 table of the flange's series (`boltingDataset`, ADR-0126); form `bolting` (ADR-0023). With the oet-datasets columns `count`, `boltDiaMm`, `studLenMm`, `nutAfMm`, `nutHMm` they are solid `volume` primitives of the bolting material: stud V = π/4·d²·L (full-diameter rod, threads ignored), nut V = (√3/2·AF² − π/4·d²)·H, mm³ × 1e-9; notes `stud Ø<d> × <L> mm`, `heavy hex nut AF <AF> × H <H> mm, bore Ø<d>`. A row with `count`, `studKg`, `nutKg` instead (a pack or company catalogue) gives `fixed` primitives. A row with neither is `dataset.value-missing`; a non-positive size or AF ≤ d is `dataset.value-invalid`; both leave out the bolting line. `boltingPrimitives(values, rowName)` is exported.
- On a tank the plate comes from the row's elevation (shell course, roof or bottom, §7.10). Otherwise the element is `elementId`, else the first shell (`evaluate.element-unknown` for an unknown id); with no shell at all (`nozzle.shell-missing`) the neck is the projection only and there is no pad or cut-out. The neck OD comes from the pipe row; without it (`nozzle.neck-od-missing`) there is no pad or cut-out. Missing dataset rows are the resolver's `dataset.*` diagnostics on the row (path `nozzles.<i>.flangeType` / `.blind` / `.davit`); the rest of the row still counts. `bucketOverride` applies to both lines.
- Pack projection tables and pad rules (§15.6) are not applied yet; the project settings are.

**Insulation (`insulationBuilder`).** Per layer, line `<layerId>:insulation` (category `insulation`, label `Insulation (hot) 50 mm`): A = Σ outside area of the elements offset by t_ins (`elementOutsideAreaM2`, §5) × (1 + extraPct); primitives `:insulation` `area(A, t_ins/1000 × ρ)` and `:cladding` `area(A, claddingKgPerM2)`. Empty `elementIds` = every element except skirts and girth flanges; unknown or unsupported elements are `insulation.element-unknown` / `insulation.element-unsupported` warnings. A tank layer covers its `tankSurfaces` (shell and/or roof, §7.10).

**Supports.** Saddles, skirts-as-parts, legs and lugs stay part instances through `supportsBuilder` (§4, §16.3: `shell.OD`/`shell.t` bindings); the built-in `builtin.saddle-set` (M2 item 7, ADR-0025) binds `shell.OD`/`shell.t`.

**Size or class not given** (ADR-0118): `nps` 0 → `nozzle.size-missing` error and no line; `cls` 0 with a flange → `nozzle.class-missing` error, neck and pad weighed, flange and bolting not.

### 16.7 Internals and platforms builders (ADR-0027)

Rates come from the item or a preset row; a looked-up row travels as builder provenance and is appended to the primitive's basis. Diagnostic paths are equipment-relative (`internals.<i>…`, `platforms.<i>…`).

**Host element.** `hostElement`: the item's `elementId`, else the first `shell` of a vessel or exchanger (an unknown id is `evaluate.element-unknown`, warning, first shell used). No shell → `internals.shell-missing` / `platform.shell-missing` (warning) and the item gives no lines (platform clips still expand). Platforms have no `elementId` and always use the first shell; elevations place items for the sketch and do not choose the element yet. ID/OD from the element basis (OD basis: ID = d − 2t).

**Internals (`internalsBuilder`).** Per item, in item order:

| Kind | Line (category, flags) | Primitives |
| --- | --- | --- |
| `trays` | `<id>:trays` (`tray`, item flags: `shopFitted: false` reads `tray-site`) | `:deck` `area(π/4·ID², kgPerM2)` × n; n = count ?? floor((top − bottom)/spacing) + 1; rate `preset('trays', presetId ?? 'GENERIC').kgPerM2` |
| | `<id>:rings` (`welded-internal`, no flags), unless `supportRing: false` | `:ring` `annulus(ID, ID − 2·w, t)` × n, w 60 / t 10 by default, host element material, form `plate` |
| `packing` | `<id>:packing` (`packing`, item flags) | `:bed` `volume(π/4·ID² × bedHeight, kgPerM3)`, kgPerM3 = item ?? `preset('packing', presetId)`; `:hold-down` `area(π/4·ID², kgPerM2)`; `:distributor-<k>` `fixed(kg)` |
| | `<id>:support-grid` (`welded-internal`, no flags) | `:grid` `area(π/4·ID², kgPerM2)` |
| `demister` | `<id>:demister` (`packing`, or `welded-internal` when `welded`; item flags) | `:pad` `area(A, kgPerM2)`, A = area ?? π/4·ID², kgPerM2 = item ?? `preset('demister', presetId).kgPerM3` × `DEFAULT_DEMISTER_PAD_MM` (150) / 1000 |
| `part` | `<id>:part`, item flags | the part instance |

Grid rates: item `kgPerM2`, else `preset('packing-support' | 'packing-holddown', presetId).kgPerM2`; neither → `internals.rate-missing` (warning, grid left out). Top below bottom without an entered count → `internals.range-invalid` (error, no tray lines). A preset row without the numeric column → `dataset.value-missing` (error); a missing dataset or row is the resolver's diagnostic on `.presetId`. The rest of the item still counts.

**Platforms (`platformsBuilder`).** Per platform, line `<id>:platform` (category `platform`), label `Platform EL <elevation>, <span>° × <width> mm`. On a tank the shell is the course at the platform's elevation (§7.4, ADR-0070) and the platform never reports `platform.shell-missing`:

- D_in = shell OD + 2·Σ thickness of the insulation layers covering the shell (`insulationThicknessOn`; an empty element list covers all but skirts and girth flanges) + 2·(clearance ?? `DEFAULT_PLATFORM_CLEARANCE_MM` = 50); D_out = D_in + 2·width.
- `:grating` `area((span/360)·π/4·(D_out² − D_in²), preset('platform', presetId).kgPerM2)`.
- `:handrail` `fixed((span/360)·π·D_out × kg/m)`, kg/m = `handrailKgPerM` ?? `preset('handrail', DEFAULT_HANDRAIL_PRESET).kgPerM`; 0 → none. Outer arc only.
- `:ladder` `fixed(height × kg/m)`, `:cage` `fixed(height × cage kg/m)` (`ladderPrimitives`, ADR-0070): kg/m = `kgPerM` ?? `preset('ladder', DEFAULT_LADDER_PRESET).kgPerM`; the cage when `cageKgPerM` > 0, or `cage: true` with `preset('ladder', DEFAULT_CAGE_PRESET).kgPerM`.
- `clips`: part instance, line `<id>:clips`, path `platforms.<i>.clips`, the part's own category.

### 16.8 Body layout: element elevations and the sketch outline (ADR-0032)

`bodyLayout(body, settings?)` (evaluate/layout.ts) places the elements of a vessel or exchanger stack along the axis and returns the outside outline the sketch draws. It is pure geometry: no weight, not part of `ProjectResult` (so snapshots and their hashes are unchanged); the UI calls it next to the evaluation.

- **Datum.** z = 0 is the first tangent line: the dish / straight-flange junction of the first element if it is a head, else the start of the first element. It is the datum of `LiquidSpec.levelMm` (bottom tangent line) and `PartInstance.elevation`. Vertical: bottom → top; horizontal: left → right.
- **Additive stack** (ADR-0022). Each element starts where the previous one ends. Lengths: shell, spool, cone, skirt, girth flange `length` (absent → 0, `valid: false` except for the girth flange); head = straight flange + outside depth (inside depth + t, KERNEL §2.1); sphere shell = its OD. A head first in the stack has its dish below z = 0 and its straight flange above; any later head has its straight flange first, then the dish, and adds its tangent line.
- **Skirts.** Skirts listed before the first other element hang below the datum, the nearest ending at z = 0: the skirt-to-head weld is taken at the bottom tangent line (the skirt overlaps the bottom dish). When that element is a cone widening upwards (a silo hopper, ADR-0084) the nearest skirt ends at the cone's top, the cone-to-shell junction, and surrounds the hopper. Later skirts stack like any element.
- **Outline.** Outside radius against z, ascending, `OUTLINE_ARC_POINTS` (16) points per arc: shell/spool/skirt/girth flange a line at OD/2; cone and conical skirt from `diameter` (start) to `diameter2` (end); hemispherical head a circle of R + t about the tangent line; torispherical head the crown (Rc + t, centre on the axis at hc = √((Rc − rk)² − (R − rk)²)) and knuckle (rk + t, centre (R − rk, 0)) arcs, exact offsets, meeting at sin α = (R − rk)/(Rc − rk); 2:1 head an ellipse with semi-axes R + t and D/4 + t (an approximation used only for drawing); flat head a plate of thickness t. Radii and depths come from `headGeometry` (defaults Rc = D, rk = 0.06·D).
- **Result.** `{ orientation, elements: [{ elementId, index, type, start, end, outline, valid }], tangentLines, min, max, maxRadius }`, mm. An element with missing or invalid dimensions is laid out with what is known (a refused head is a stub of its straight flange) and `valid: false`; the body builder reports the reason.

### 16.9 Piping builder (ADR-0040)

`pipingBuilder` (evaluate/piping.ts) weighs the Piping/coils tab (PRD §8.7). It reads pipe rows (`pipe.b36`) and fitting rows (`fitting.b169`) through the dataset resolver; the weights come from geometry (`torus`, `pipe`). Internal items carry `installedDuringTest: true` (they displace test water, §8.1); every item carries its `shopFitted` flag. The `coil` and `piping` categories share the "coils / attached piping" rule row, so a site-fitted flag does not change the buckets today. Item order is kept; diagnostics are on `piping.<i>.…` paths.

| Item | Line (category) | Primitives |
| --- | --- | --- |
| `coil`, `limpet` | `<id>:coil` (`coil`) | `:coil` `torus(Dm = meanDiameter, pitch = pitch ?? pipe OD + 50 mm, turns, or H = height, nps, schedule, halfPipe = 1 for a limpet)`, form `pipe`, material `materialSpecId`. Turns win over the height. The basis notes the defaulted pitch. |
| `coil`, `limpet` with `fluidDensity` | `<id>:fluid` (`liquid`) | `:fluid` `volume(L × π/4 × ID² (× ½ for a limpet), fluidDensity)`, with L = turns × √((π·Dm)² + p²) and ID = OD − 2·wall from the pipe row. Operating weight only (the `liquid` rule row). |
| `run` | `<id>:piping` (`piping`) | `:pipe` `pipe(nps, schedule, length)`; then, in `FITTING_KINDS` order, `:<kind>` `fixed(fitting(kind, nps, schedule).kg)` × count, form `fitting`, note `90° elbow NPS 6 SCH 40`; the fitting row travels as provenance. |
| `run` flanges (ADR-0087) | same line | `:flange` `fixed(flange(flange.texasflange, nps, run.flange.cls, run.flange.type).kg)` × count, form `forging`; `:flangePair` the same × 2·count, plus one bolting set per pair from `bolting(nps, cls)` (`boltingPrimitives`, §3): `:flangePair:studs` × count·n, `:flangePair:nuts` × 2·count·n, form `bolting`. Flanges and bolting take the form defaults, not the run's pipe spec. |
| `run` closures (ADR-0087) | same line | `:closures` `annulus(od = pipe OD, id = annulusOf pipe OD, t = closures.thickness)` × count, form `plate` (`plate-circle(pipe OD, t)` without an inner pipe), material `closures.materialSpecId`. |

Placement: `elementId` and `levelRangeMm = [elevation, elevation + height]` for coils (liquid levels, sketch). Problems: no turns and no height → `piping.turns-missing` (error, no line); a missing pipe row → the resolver's `dataset.*` diagnostic on `piping.<i>.schedule` (no line); a missing fitting row → `dataset.*` on `piping.<i>.fittings.<kind>` (that fitting is left out); reducers have no dataset rows (`fitting.b169` has elbows, tees, caps and return bends) → `piping.fitting-unsupported` (warning, left out; enter them as loose attachments); flanges or flange pairs without `run.flange` → `piping.flange-missing` (warning, left out); a flange class/type the catalogue lacks → the resolver's `dataset.*` on `piping.<i>.flange`, a missing bolting row on `piping.<i>.fittings.flangePair`; an `annulusOf` that is not another run with a pipe row → `piping.annulus-unknown` (error, closures as discs), an inner pipe whose OD is not smaller than this run's bore → `piping.annulus-invalid` (error); an unknown `elementId` → `evaluate.element-unknown`. Welds, supports and clips of piping are not modelled.

### 16.10 Lining builder (ADR-0041)

`liningBuilder` (evaluate/lining.ts) weighs lining, weld overlay and cladding layers (PRD §8.9) on the **inside** surface of the covered elements. Per layer, line `<layerId>:lining` (source `lining`, category `lining`, label `Lining 3 mm` or `Lining 20 kg/m²`), one primitive `:lining` over A = Σ inside area of the covered elements, `elementOutsideAreaM2(e, −e.thickness)` (the element's surface offset inwards by its own thickness: cylinders π·ID·L, cones on the mean inside diameter, dished heads their inside dish plus the straight flange at the inside diameter, flat heads the inside disc). Rate, first match wins:

| Layer gives | Primitive |
| --- | --- |
| `kgPerM2` | `area(A, kgPerM2)` |
| `thickness` and `density` | `area(A, thickness/1000 × density)` |
| `thickness` and `materialSpecId` | solid `volume(A × thickness/1000)`, ρ from the spec |
| anything else | `lining.rate-missing` (error, path `lining.<i>.thickness` or `.density`), no line |

`materialSpecId` is also the primitive's material (form `plate`, for the MTO). An empty `elementIds` covers every element except skirts and girth flanges (as insulation); an unknown id is `lining.element-unknown` and an element without an inside area `lining.element-unsupported` (warnings on `lining.<i>.elementIds[.k]`, the rest still counts). The `lining` category has the all-buckets rule row. Tubesheet cladding (`tubesheets[].cladding`) reuses the layer shape but is weighed on the tubesheet line (§6.5), not here.

### 16.11 Part preview (`evaluatePart`, ADR-0050)

`evaluatePart(ctx, part | compiled, { qty, inputValues?, materialSpecId? }, { bindings?, formDefaults?, id? })` weighs one part use without an equipment, for the custom part sheet (PRD §12.6): the part (a draft need not be in any library) is compiled with the pack tables of the packs the project references, expanded with the entered `bindings` (no second pass: `equipment.*Kg` are entered like any binding), and each primitive goes through the same material resolution (the instance's material, the equipment's `formDefaults`, the project form-defaults) and `geometry/` evaluation as an equipment line (`evaluatePrimitive`, shared with `evaluateEquipment`). Returns `{ expansion, primitives, finishedKg, basis, diagnostics }`: the expansion's inputs/basis/provenance, one `PrimitiveResult` per part primitive in part order (signed kg × qty; ids `<id>:<primitive id>`, default id `preview`), the line mass by the §1 rule (floored at 0 with `line.negative-mass`), the line basis, and compile, input, material, geometry and line diagnostics in that order. A part placed on an equipment with the same binding values weighs the same.

### 16.12 Vessel jackets (`evaluate/jackets.ts`, ADR-0085)

`VesselBody.jackets` (DATA-MODEL §3, PRD §8.7, §11 jacketed reactor) are weighed by the body builder after the element lines, in jacket order. `vesselJacketGeometry(body, jacket, settings)` gives the geometry the builder, the sketch and the UI share; `jacketItems(ctx)` the lines.

- **Band.** [bottom, top] mm from the datum (with `bottomHead`: [0, top]) must lie on cylindrical pieces of the stack (`bodyLayout`): shells, spools and head straight flanges. A band reaching a cone, a dish, a sphere shell, a girth flange or beyond the stack → `jacket.band-invalid` (error, no lines). V_band = Σ π/4·OD²·ℓ, A_band = Σ π·OD·ℓ over the pieces.
- **Conventional** (gap g, thickness t, closure thickness tc = `closureThickness` ?? t; missing t or g → `jacket.dimension-missing`): jacket ID Dj = host OD + 2g, the host being the first `shell` in the band. Line `<jacketId>:jacket` (category `pressure`, source `elements`): `:shell` `cylinder(Dj, ID, t, L)`; `:closure-top` and, unless `bottomHead`, `:closure-bottom` `annulus(Dj, vessel OD at that end, tc)`, the rings inside the band ends. With `bottomHead` the first element must be a dished head (`jacket.head-invalid`): `:head` is a solid `volume` from `headGeometry` of the same head type at ID Dj, thickness t, no straight flange (torispherical radii by default, blank from `heads.blank`), its tangent line at z_j = −(vessel head outside depth + g) + jacket head inside depth so the gap at the apex is g (2:1 heads: z_j = −(t_v + g)/2), and the shell runs from z_j to top. Jacket side V = jacket inside (head dish + π/4·Dj²·(top − z_from)) − vessel outside (with `bottomHead`: dish inside + dish material; + V_band) − the rings' volume.
- **Dimple / limpet** (by area): `:area` `area(A, kgPerM2)`, A = A_band (+ the first head's dish outside area with `bottomHead`); a limpet with no `kgPerM2` → `jacket.rate-missing`. A **dimple** with no `kgPerM2` is weighed by its sheet (ADR-0097): `:area` solid `volume(A × t/1000)` of the jacket material (areaM2 = A, form `plate`), t = `thickness` ?? `preset('dimple', presetId ?? DEFAULT_DIMPLE_PRESET).tMm` (`DIMPLE JACKET 14 GA`, its provenance on the primitive); a missing row → the dataset diagnostic on `presetId`, no line. Flat-sheet mass: the embossing is not added (oet-datasets `scripts/preset.dimple/REVIEW.md`: Mueller panels weigh 0–13 % more). V = A × gap (the mean channel depth, approx.) when a gap is given. A geometric half-pipe coil is a Piping/coils `limpet` item (§16.9), not a jacket.
- Material `materialSpecId`, else the plate form-default.
- **Jacket side.** `<jacketId>:jacket:fluid` (category `liquid`, operating only): `volume(V, fluidDensity)`, the jacket full, when `fluidDensity` is set. `<jacketId>:jacket:test-water:shop` (when `hydrotest.shopFill` is `full`) and `:site` (always) (category `test-water`, each with the bucket override of the vessel's test water lines, so it lands only in its own hydrotest bucket): `volume(V, test water density)`, density by `resolveTestWaterDensity`; none when `testFill` is `none`, or when `hydrotest.waterWeightOverride` is set (the override is the whole test water; info `jacket.test-override`). A jacket without a volume (dimple/limpet without a gap) gives no fluid or test lines (info `jacket.volume-missing`).
- Not modelled: insulation over the jacket (insulation layers cover the vessel elements), jackets on cones or top heads, jacket nozzles, spiral baffles in the annulus. The jacket does not change the vessel's own liquid or test water.

### 16.13 Hairpin / double-pipe sides (`evaluate/hairpin.ts`, ADR-0087)

A hairpin (`type: 'hairpin'`) is a template over the piping list (PRD §9.7): a vessel body, usually with no elements, whose weight is the piping builder's runs (§16.9) and whose two fluids are in the runs that name a `side`. The body builder gives a hairpin with a vessel body no stack compartment; instead `hairpinBodyLiquids` returns one compartment per side that has a sided run and `testSides` (shell, tube, those present), so operating liquids take `side` like an exchanger's (no side → the first test side, info `liquid.side-default`) and each hydrotest has one water line per side (§8.1).

Per `run` with a `side` (pipe row OD, wall; ID = OD − 2·wall):
- fluid area A_f = π/4·ID², or π/4·(ID² − OD_in²) when `annulusOf` names a valid inner run (`runAnnulus`); an invalid one adds nothing (the piping builder reports it);
- pipe: A_f × length;
- each `elbow90`, `elbow45`, `returnBend`: V = count · m / ρ_cat · A_f / A_metal, with m the `fitting.b169` mass, ρ_cat = 7850 kg/m³ (the density the catalogues are printed at: B36.10M 0.0246615 = π·ρ·1e-6) and A_metal = π/4·(OD² − ID²). A bend with the pipe's wall holds A_f / A_metal of its metal volume, so no centreline dimension is needed. Tees, caps, reducers and flanges are left out (small).
- Full volume = Σ over the side; levels run 0 … the side's largest bore ID and fill the side linearly (a pipe circuit runs full; a level is read as a share). A run without a pipe row or a fitting without a row adds nothing (reported by the piping builder).

`bodyCompartment` returns the same side compartments for the UI (it needs the dataset resolver). Runs are usually `external`, so nothing displaces. Elements on a hairpin are weighed but hold no fluid (info `hairpin.elements-no-liquid`); no sided run → no compartment (`evaluate.volume-missing`). A hairpin at maturity detailed is not asked for nozzle rows (its connections are run flanges, `maturity.mismatch` on supports only). A hairpin with a legacy exchanger body is evaluated as that body (§6).

### 16.14 Centre of gravity (`evaluate/position.ts`, `evaluate/cg.ts`, `geometry/centroid.ts`, ADR-0111)

The CG of each bucket from the same lines that give the weights (PRD §8.2, §9: "CG height from the same model").

**Frame.** Axial position `axialMm` along the main axis from the body layout datum (§16.8: the first tangent line, or the start of the first non-skirt element; vertical up, horizontal left → right); tanks and spheres from their own z = 0 (tank: top of the bottom plate; sphere: as its layout). `offsetMm = [a, b]` across the axis: on a vertical body the plan directions towards 0° and 90° of the nozzle orientation; on a horizontal body `a` is the height above the axis (0° = up) and `b` is towards 90°. `cg.baseMm` (vertical bodies) is the lowest point the equipment stands on: min(layout bottom, leg bottoms, sphere column bases); tanks −(bottom sketch thickness).

**Bucket CG.** `centreOfGravity(lines, frame)`: for each bucket, wᵢ = finishedKgᵢ × (1 + allowancePctᵢ) over the lines in it (the allowance sits where its line does), axial = Σ wᵢ zᵢ / Σ wᵢ and offset = Σ wᵢ oᵢ / Σ wᵢ over the lines with a position. `placedKg` = Σ wᵢ of placed lines, `totalKg` = Σ wᵢ of all lines (the bucket total); a bucket with no placed mass has no entry. `unplacedLineIds` lists lines with mass and no position. No diagnostic: the UI shows the coverage.

**Line positions** (`createPositioner`; a builder's `ItemPlacement.position` wins):

- *Shell elements, skirts, girth flanges*: the centroid of their outline as a thin surface of revolution (`surfaceOfRevolutionCentroid`, frustum lateral areas; a cylinder at mid-length; a head of depth h from its tangent line at about h/2 for a hemisphere). Insulation and linings: the area-weighted centroid of the elements they cover (empty `elementIds` = every element except skirts and girth flanges).
- *Nozzles*: their elevation, else the middle of the host element (the first shell without one). With an orientation, offset = radial(R_o + L/2, θ), L = projection (entered, else the settings table, else 0); a nozzle on a head apex (r < 0.03 R) is on the axis.
- *Supports*: saddle sets with n ≥ 2 at the TL midpoint, R_o below the axis (horizontal; n = 1 at its elevation); ring girder at elevation + (h + 2 t_r)/2; legs at bottom − L/2; base ring at the layout bottom; anchor chairs at bottom + h_g/2; support lugs at bottom + 0.15 × (top TL − bottom); other parts at their elevation, else their element's centroid.
- *Internals*: tray sets at mid-span; packing at bottom + bed/2 (its support grid at the bottom); demisters at their elevation; with no elevation the element centroid.
- *Platforms* (vertical bodies): at their elevation, mass-weighted with the ladder and cage at elevation − H/2. Horizontal-vessel platforms have no position.
- *Exchangers*: tubes, baffles, tie rods, impingement plate, longitudinal baffle and expansion joint at the middle of the shell-side span; floating-head cover and backing ring at the rear tubesheet; pass partitions at the middle of the front head; tubesheets at their face.
- *Spheres*: shell at the centre; columns at base + L/2, bracing at base + h/2. *Jackets*: the band middle (a jacket round the bottom head starts at the layout bottom).
- *Tanks*: courses at mid-height; bottom plate and stiffeners at −t/2; curb angle and roof handrail at the shell top; wind girders at their z; stairs at H/2; roof plate at its profile's surface centroid; roof stiffeners at H, rafters and girders at H + rise/2, columns at (H + rise/2)/2; nozzles at their elevation (else mid bottom course), oriented on the shell; insulation area-weighted over shell and roof.
- *Liquids and test water*: the centroid of the liquid below its level (`Compartment.centroidMm`). Vessel stacks are sliced: vertical bodies by full discs, horizontal ones by circle segments below the level (`circleSegmentBelow`: area r²·acos(−s/r) + s√(r² − s²), first moment −⅔(r² − s²)^{3/2} about the axis), integrated by composite 5-point Gauss–Legendre (`integrateGL`), so a horizontal partial liquid has an offset below the axis. Spheres and tanks use the level-axis form h̄ = L − ∫₀ᴸ V(h) dh / V(L) (`levelAxisCentroidMm`). Displacement by installed internals is ignored for the centroid. Exchanger tube side: the front and rear heads full plus the bores at the middle of the shell span.
- *No position*: custom-body lines, hairpin runs and their liquids, loose attachments, project/library parts with no elevation and no element, and anything a rule above does not cover.

Accuracy: shell positions are thin-shell (mid-surface) centroids; the error against the solid centroid is O(t/D). Reference cases check `cgMm` and `cgOffsetMm` (TESTING §2).

### 16.15 Joints of the element stack (`evaluate/joints.ts`, ADR-0116)

Two elements next to each other in a stack meet at a joint: the end of one, the start of the next. The last leading skirt meets the first other element, or the top of it when that is a cone widening upwards (a hopper, ADR-0084). The wall at an end is [ID, OD] there (`diameter2` at the end of a cone or a tapered skirt).

**Lined up** (all on diameter, mm): one wall lies within the other ± 3, or the mean diameters agree within 3; a flat head may be larger than the shell it closes; a head between two shells may sit inside the shell (ADR-0099: head OD from shell ID − 20 to shell OD + 3); a skirt lines up when its wall overlaps the body wall within 20. Girth flanges, whole spheres and elements with a size missing are not judged.

**Warning.** `jointDiagnostics(elements)` gives one `element.diameter-mismatch` per joint of a vessel or exchanger that is not lined up, on the head, cone or skirt rather than the shell. Weights are not changed: each element is still weighed at its own size.

**Following an edit.** `followDiameters(before, after)` compares a stack on either side of one edit, by element id. From each element whose ID or OD at an end changed, a neighbour that was lined up before and was not itself edited moves by the same amount in its own basis (given by OD → by the change of OD), and so on along the stack; a cone or tapered skirt moves only the end at the joint, so the change stops there. Returns the new stack and the list of what moved. Example: shell ID 2400 → 3000, t 12: heads 2400 → 3000, skirt OD 2424 → 3024. The UI applies it in the same undo step and shows the list (PRD Q32); `evaluate/` never changes a size.

### 16.16 Items that repeat (`evaluate/placement.ts`, ADR-0133)

`PartInstance.repeat { to, every, around }`: levels = ⌊(to − elevation) / every⌋ + 1, at least 1. The item is weighed as qty × levels × around at the middle of its levels. Example: 500 to 5000 every 2000, 4 round the shell → 3 levels, 12 items, centre at 2500.

## 17. Snapshots (`snapshots/`, PRD §17, DATA-MODEL §7, ADR-0019)

"Issue revision" freezes one equipment: its inputs, the resolved settings, part versions and dataset rows, and the full result. Pure: ids, timestamps and the engineer profile are passed in.

### 17.1 Content hash

- `canonicalJson(value)`: RFC 8785 style — object keys sorted by UTF-16 code units, no whitespace, numbers and strings as `JSON.stringify` writes them (shortest round-trip numbers, `-0` → `0`). Values JSON cannot hold behave as `JSON.stringify` treats them (`undefined` dropped from objects, `null` in arrays; non-finite numbers `null`), so a value and its JSON round trip give the same text. Cycles and bigints throw (no kernel document has them).
- `sha256Hex(bytes)`: FIPS 180-4 SHA-256 in the kernel (no WebCrypto: its digest is async and a global). UTF-8 via `utf8()`. `contentHash(value)` = `"sha256-" + sha256Hex(utf8(canonicalJson(value)))`.
- `snapshotContentHash({ inputs, resolved, result })`: each part is first normalised through its schema (so a snapshot and its stored JSON hash the same; unknown result keys from a newer app stay inside the hash), and `resolved.settings.rateCard` is left out: **cost is not hashed**, so a package exported with "strip cost data" still verifies. Metadata (id, rev, reason, issuedAt, preparedBy, appVersion, datasetVersions) is not hashed; the dataset rows themselves are.
- `verifySnapshot(s)` → `{ ok, recorded, actual }`; an invalid snapshot is `actual: 'invalid'`, never a throw.

### 17.2 Issuing

- `buildSnapshot(equipment, evaluation, meta)`: deep copies of the equipment and `evaluation.resolved` / `.result`, `datasetVersions`, `schemaVersion` = current, then the hash. Validated against `SnapshotSchema`; bad metadata is `snapshot.invalid` (path = field).
- `issueRevision(ctx, equipmentId, { id, issuedAt, preparedBy, appVersion, rev?, reason?, nextWorkingRev? })` evaluates the equipment as stored in `ctx.project` and returns a **new** project: snapshot appended, the equipment's `workingRev` = `nextWorkingRev ?? nextRevLabel(rev)`, `updatedAt` = `issuedAt`. `rev` defaults to the working rev. Refused: unknown equipment (`snapshot.equipment-unknown`), a rev label already issued for that equipment (`snapshot.rev-exists`; snapshots are immutable). A result with evaluation errors is issued with a `snapshot.has-errors` warning.
- `nextRevLabel`: a trailing number increments keeping its width (`0` → `1`, `R09` → `R10`); trailing letters count like spreadsheet columns keeping case (`A` → `B`, `Z` → `AA`); otherwise `-1` is appended.

## 18. Packages and diff (`package/`, PRD §18, DATA-MODEL §8, ADR-0019)

### 18.1 Layout and integrity

`.tonnage.zip`, plain pretty-printed JSON inside. Every JSON file but the manifest is written with object keys sorted (the order of `canonicalJson`), so its bytes, and the content hash over them, depend on content only, not on the key order of the document in memory (ADR-0048):

| Path | Content |
| --- | --- |
| `manifest.json` | DATA-MODEL §8 manifest |
| `project.json` | the `ProjectDoc` (an equipment package carries a trimmed one, §18.2) |
| `parts/<id>@<version>.json` | user-library parts the evaluations expanded (ids URI-encoded) |
| `packs/<id>@<version>.json` | installed packs the project references in `scoped.packs` |
| `datasets/overrides.json` | `{ pack, library }`: the sender's pack- and library-layer overrides of rows the evaluations used, and every one of `materials` and `support.*` (read as whole tables) |
| `supports/sizes.json` | `SizeTable[]`: the sender's own support sizes for all projects, for the tables of the parts used (§15.8); on import they land in `scoped.sizeTables` under the project's own |
| `materials/specs.json` | user-library material specs the evaluations or form-defaults use |
| `assets/<id>` | every `imageAssetId` referenced in the files above |
| `reports/<name>` | optional generated reports (PDF) |

- The zip is deterministic: entries sorted by path, fixed timestamp 1980-01-01 00:00 (built from local fields, so equal in every time zone), deflate level 6. Same inputs → same bytes.
- `manifest.contents` lists every file but the manifest, sorted. `manifest.contentHash` = `contentHash({ files: { <path>: "sha256-<hex of the bytes>" } })` over those files (`packageContentHash`).
- Built-in parts and the vendored datasets are not packaged (they ship with every app); `manifest.datasetVersions` records the versions the working state used, and issued revisions carry their own frozen rows.

### 18.2 Export

`buildPackage(project, env, opts)` / `exportPackage(...)` (`opts`: `kind`, `equipmentIds` for an equipment package, `exportedAt`, `appVersion`, `sender`, `stripCost`, `assets` id → bytes, `reports` name → bytes) evaluate the exported equipment with the sender's `env` to find what they use from outside the project. An **equipment package** keeps only the selected equipment, their snapshots, the sub-categories they use, and the project parts (by id + version), specs and dataset overrides their evaluations use; `scoped.packs` is kept. **Strip cost** removes `settings.rateCard` and every snapshot's `resolved.settings.rateCard` (hashes stay valid, §17.1). Diagnostics: `package.pack-missing` (referenced pack not installed), `package.asset-missing` (warning; still exported). Refused: `package.no-equipment`, `package.equipment-unknown`, `package.bad-path` (report names must be plain file names).

### 18.3 Read

`readPackage(bytes, { maxBytes? })` never throws. Refused (`ok: false`, `error.code`): `package.not-a-zip`, `package.too-large` (declared size over `maxBytes`, default 256 MiB, checked before inflating), `package.manifest-missing`, `package.manifest-invalid`, `package.bad-format`, `package.newer-format` (format version above this kernel's), `package.project-missing`, `package.project-invalid` (`migrate()` failed, including a newer schema). Survivable problems are diagnostics on an `ok` result: `package.hash-mismatch`, `package.file-missing`, `package.file-unlisted`, `snapshot.hash-mismatch` (errors), `package.bad-path` (unsafe entry skipped), `package.part-invalid` / `pack-invalid` / `overrides-invalid` / `specs-invalid` (side file skipped).

### 18.4 Import (project-scoped)

- `landPackage(pkg, { datasetVersions? })` makes the package project self-contained on the recipient's machine without touching any global library: packaged parts and specs become `scoped.parts` / `scoped.specs` with `scope: 'project'` (an existing same-identity entry wins; a different body is `package.part-conflict` / `package.spec-conflict`); pack and library overrides collapse into `scoped.datasetOverrides`, per row in the resolver's order pack ← library ← project, keeping the id and note of the highest source. Packs are returned for the caller to pass as `env.packs`, not installed. With the recipient's loaded `datasetVersions`: `package.dataset-version` / `package.dataset-missing` warnings. Working weights then equal the sender's; layer labels in provenance and `parts[].layer` read `project` (that is where the data now lives).
- `importEquipment(target, source, { mode, importedAt, newId?, equipmentIds? })` returns a new target. No collision: added with ids and revisions. `merge` (same id → new revision): working state replaced, the source's snapshots the target lacks (by snapshot id) appended; same id with a different hash keeps the target's (`package.snapshot-conflict`); a new snapshot reusing an issued rev label is kept with `package.rev-duplicate`. `copy`: added under new ids (`remapEquipmentIds`: the equipment id first, then every UUID under an `id` key in sorted-key walk order; every string equal to a replaced id follows, e.g. `elementId`); revisions stay with the original (`package.copy-revisions-skipped`, info); without `newId` → `package.copy-needs-ids`. Missing sub-categories are added (same id, ordered last). Scoped data merges by identity with the target winning conflicts (`package.part-conflict`, `package.spec-conflict`, `package.override-conflict`, `package.pack-version`). Settings stay the target's; `package.settings-differ` (info) when the source's differ, rate card aside.

### 18.5 Diff

- `diffEquipmentResults(a, b)`: per-bucket `{ a, b, delta }` triples (delta = b − a, per unit) and line changes matched by line id — `changed` (any of `LINE_DIFF_FIELDS` differs exactly: label, category, finishedKg, orderedKg, areaM2, volumeM3, buckets, allowancePct, basis, primitives) and `added` in b's order, then `removed` in a's order; `deltaKg` = b − a of `finishedKg`; unchanged lines are counted only.
- `diffSnapshots(a, b)`: the same plus `revA`, `revB`, `sameEquipment`, `sameInputs`.
- `diffProjectResults({ project, result }, { project, result })`: equipment by id (`added`, `removed`, `changed`, `unchanged`) with weights × each side's qty (a qty change alone is `changed`), the per-unit line diff, and project totals.
- **Cost delta** (ADR-0093): only when both sides carry a rate card with the same currency label. Each side is priced with its own card (§19.6): a snapshot with `snapshotCost(snapshot)` = `equipmentCost(inputs, result, resolved.settings.rateCard, { scrapPct: inputs.settingsOverride.scrapPct ?? resolved.settings.scrapPct })`; a project with `projectCost`. `CostDiff` = `{ currency, material, fabrication, extras, total }`, each `{ a, b, delta }` cost triples (modelled / allowance / total, delta = b − a). `diffCosts(a, b, { qtyA, qtyB })` is the primitive. `SnapshotDiff.cost` is per unit; `ProjectEquipmentDiff.cost` is × qty (the side without the equipment counts zero); `ProjectDiff.cost` = `{ currency, equipmentTotal, extras (project scope), total }`. No card on either side: no cost, no diagnostic; on one side only: `diff.cost-one-side` (info); different currencies: `diff.cost-currency-mismatch` (warning), no conversion. `SnapshotDiff.diagnostics` and `ProjectDiff.diagnostics` hold these. A rate change alone leaves an equipment's `status` as it is (status is about the model) and shows in its cost delta.
- `diffProjects({ project, env }, { project, env })`: `evaluateProject` each side, then `diffProjectResults`; returns `{ a, b, diff }` with both evaluations.
- `diffPackages(a, b, { env, datasetVersions?, scope? })`: each `TonnagePackage` is landed (`landPackage`, §18.4) and its working state evaluated on this machine with the package's packs ahead of the installed ones (the sender's pack versions win by id); then `diffProjectResults`. Returns `{ a, b, scope, diff }`, each side with `kind`, `manifest`, `project`, `result` and the landing `diagnostics`. Scope `auto` (default): when exactly one side is an equipment package, only the equipment it carries are compared; the project package's other equipment are listed in `scope.outOfScope` and left out of the totals and of the project cost (project-scope extras apply to the compared equipment). Scope `all` compares every equipment. Issued revisions inside packages are compared with `diffSnapshots`.

## 19. Report models (`outputs/`, PRD §19, ADR-0029)

Reports print what the evaluation produced; `outputs/` regroups it and sums subtotals, and the web renderers (ADR-0004) only format and round (§13). Pure; nothing throws. Masses kg, areas m², volumes m³, dimensions mm; equipment models are per unit.

### 19.1 BOM sections, nozzle schedule, insulation

- `bomSections(result)`: lines grouped by category in PRD §19.4 order — `pressure` (pressure); `nozzles` (nozzle, bolting); `supports` (support, anchor-bolt); `internals` (welded-internal, tray, packing); `externals` (welded-external); `piping` (coil, piping); `platforms` (platform); `insulation` (insulation, fireproofing); `lining`; `loose`; `liquids` (liquid, test-water). Only non-empty sections, lines in evaluation order; subtotals `finishedKg` = Σ finished, `orderedKg` = Σ (ordered ?? finished). `bomSubtotals(result, bucket = 'fabrication')` (live panel): per section Σ finished mass of the lines flagged for the bucket (non-zero sections, `BOM_SECTIONS` order), the allowance on its own (`Σ finished × allowancePct`) and each as a share of the bucket total, so `Σ sections + allowance = weights[bucket].total`. `bucketCode(flags)` prints `F E O SH SS` (`–` for none).
- `nozzleSchedule(equipment, result, settings)` (resolved settings): per nozzle row, in row order — mark, qty, NPS, class, type, schedule; projection = row value, else `projectionFor(projectionTable, nps)` (none for LWN); pad = the `:pad` annulus `od` × `t` as built; bolting = `:studs` qty ÷ row qty per nozzle, the stud note and the bolting line kg; kg = nozzle line + bolting line finished mass.
- `insulationRows(equipment, result)`: per layer with a line — kind, thickness, density, cladding kg/m², extra %, area A (`:insulation` primitive `areaM2`), insulation and cladding kg (their primitives) and the line kg.

### 19.2 MTO

`equipmentMto(equipment, result, { scrapPct?, multiplier? })`: every primitive with a resolved material on a line whose category is not `liquid`, `test-water` or `anchor-bolt` adds its signed finished mass and its ordered mass (`orderedKg ?? finishedKg`) to two rows: family × form (manager view) and spec × form × stock size (procurement view). Stock size (`stockSize`): plate → `t`; a plate-form solid `volume` (dished head) → the nominal `thickness` of the line's source element; pipe → `nps` + `schedule` (pipe, coil); tube → `od` + `wall`; rolled section → `designation`; `bar` → its shape and sizes (`Round 24`, `Flat 50 × 10`), both in plate form too; other forms none. Holes (negative qty) subtract. Scrap = ordered × `scrapPct[form]`, procurement = ordered + scrap; `lengthM` sums pipe/tube/section lengths. Primitives without a material add their finished mass to `unassignedKg`. Rows sort by family id then form (PRD §14 order), and by spec name, spec id, form, then size. All masses × `multiplier`. `mergeMto(list)` sums rows with equal keys.

### 19.3 Equipment report

`equipmentReport(project, source, { appVersion, generatedAt, preparedBy? })`, source = `{ equipment, evaluation }` (working state) or `{ snapshot }`:

- Header: project name, client, enquiry/job no., unit system, tag, service, qty, type, maturity, design code, unit/area; rev (snapshot rev, else `workingRev`, with `working`); doc number = `equipment.docNumber`, else `documentNumber(project.docNumberPattern, { proj: jobNo → enquiryNo → name, area: unitArea, tag, rev })` — `{PROJ}`, `{AREA}`, `{TAG}`, `{REV}`; an empty value removes its placeholder and one adjacent `-`, `_`, `/` or `.`; date (issue date, else `generatedAt`), prepared by, app version, dataset versions sorted by name, content hash (the snapshot's, else `snapshotContentHash` of the working inputs, resolved settings/parts/rows and result: what a revision issued now would record; absent if the inputs do not validate).
- Body: weights, liquids (liquid and test-water lines with net volume), `bomSections`, `nozzleSchedule`, `insulationRows`, `equipmentMto` with the equipment's resolved scrap %, appendix (expanded parts, quick-thickness `calcLine`s per element, rule matrix in force = project rows with the equipment's row overrides, allowance fraction per category present), diagnostics.

### 19.4 Project report

`projectReport(project, result, options)`: per equipment in project order — tag, service, type, qty, maturity, sub-category (id and name), working rev, doc number, weights per unit and × qty, error and warning counts; `totals`, `subCategories` (with names) and `softItems` (with service) from `ProjectResult`; project MTO = `mergeMto` of each equipment's MTO × qty with its own resolved scrap %; dataset versions = union over equipment (a dataset at two versions lists both).

### 19.5 Tank sections (ADR-0079)

`equipmentReport` adds `tank: TankReport` for tank bodies (`tankReport(equipment, result, { settings, stairRules? })`, `outputs/tank.ts`); other bodies have none. Geometry is the tank builders' own pure helpers, masses are the evaluated lines', nothing is re-weighed; a line the result does not hold (area not entered, builder error) leaves its mass out, never 0.

- `courses`: per course, bottom course first — elevations from the top of the bottom plate, height, thickness, material, plate count (`tankCourses`), mid-surface area π·Dm·h, finished and ordered mass of `<eq>:course:<i>`; `plateCount` = Σ plates; `capacityM3` = π/4·D²·H (full to the top of the shell, ADR-0075).
- `bottom`: `tankBottom` geometry at the lap in force (`bottom.lapPct` ?? project `lapAllowancePct.bottom`) and its lines (`:bottom:annular|sketch|upper`, `:bottom-stiffeners`).
- `roof`: `tankRoof` geometry at `roof.lapPct` ?? project `lapAllowancePct.roof` (rise, slant, covered and plate area) and the plate and flat-roof stiffener lines.
- `structure`: on a supported cone, rafters, girders and columns as entered (section, count) with the length entered, else the geometry's (rafter slant, girder polygon side from `tankRoofStructure`; columns none), and the mass of `<eq>:roof:<part>`.
- `girders`: curb angle section and mass; wind girders in input order with elevation, section (or built-up; none entered = the IS 803 default of ADR-0074 applies) and mass.
- `access`: the stairway or ladder, roof handrail and platform lines.
- `hydrotest` and `liquids`: the equipment's inputs echoed, so the page shows what the liquid rows were computed from.
- `sketch`: `tankSketch(body, { insulationMm, stairRules })`, the same geometry the live panel draws (ADR-0072); `stairRules` = `tankSketchStairRules(datasets)`, without it a spiral without entered turns is a stand-in.

`bodyCompartment(equipment, effectiveSettings, query?)` (evaluate/elements.ts, ADR-0035) returns the liquid compartment the body builder offers for a query (whole vessel, or one element alone), so the UI can show the valid level range and full inside volume without computing geometry. `undefined` for bodies with no volume model.

### 19.6 Cost (`outputs/cost.ts`, PRD §16, ADR-0090)

The rate card (`settings.rateCard`, DATA-MODEL §1) is applied to the weights the evaluation already produced; nothing is re-weighed and nothing is stored in `EquipmentResult` (cost is not hashed, §17.1). No rate card → `equipmentCost` and `projectCost` return `undefined`, so a cost page exists only with a card. The product ships no prices; tests use synthetic cards in a made-up currency. The reports lay the kernel's cost out as cost pages (ADR-0092): `equipmentCost` for an equipment report (`snapshotCost` for an issued revision), `projectCost` for the project roll-up; they exist only with a card and are left out when the export strips cost. Every cost is a triple `{ modelled, allowance, total }`: the cost of the modelled weight, the cost of the allowance weight (the uncertainty, from the allowance matrix, §9) and their sum, so the margin is never hidden (PRD §7).

`equipmentCost(equipment, result, rateCard, { scrapPct })`, one unit, in the card's currency:

- **Material.** Every primitive with a material on a line the MTO takes (§19.2: not `liquid`, `test-water`, `anchor-bolt`) is priced on `ordered × (1 + scrapPct[form])` kg, ordered = `orderedKg ?? finishedKg`, signed (holes subtract, as in the MTO), so a family × form row's kg is the MTO procurement kg. Rate: the card row with the primitive's family × form × spec, else the family × form row without a spec; first match wins. Allowance = cost × the line's `allowancePct`. Rows: family × form (× spec when a spec row priced it), with ordered, scrap and priced kg and a basis `cs plate: 5,072.1 kg (ordered 4,611 + scrap 461.1) × 2 XC/kg = 10,144.2 XC`. No row → `unpriced.material` and `cost.material-rate-missing` (warning; the spec is named when the family × form has rows for other specs). Primitives without a material (insulation, loose weights) → `unpriced.unassignedKg`, `cost.unassigned-mass` (info): price them with an extra.
- **Fabrication.** Lines with the `fabrication` bucket at their finished kg (allowance kg = finished × `allowancePct`; ordered blanks are not fabricated weight). Class = `equipment.type`; family = the main family of those lines: the largest Σ finished kg of materialed primitives (a tie goes to the first family id), so fabrication lines without a material are priced with the rest. An exchanger whose result has a `bundle` and whose card has an `exchanger-bundle` row (`COST_BUNDLE_CLASS`) for the bundle's main family prices the bundle lines apart at that class and the rest at `exchanger` × their own main family; without such a row the whole equipment is one class. No row → `unpriced.fabrication`, `cost.fabrication-rate-missing`; nothing with a material → `cost.fabrication-family-missing` (warnings). Basis `vessel-horizontal, cs: 4,442.8 kg × 4 XC/kg = 17,771.2 XC`.
- **Extras** with scope `equipment`, per unit: lumps (no allowance), then each percentage of material + fabrication + lumps (percentages do not compound; each takes the same fraction of the base's allowance).
- `total` = material + fabrication + extras; `uncertaintyPct` = total.allowance ÷ total.modelled (0 when nothing is priced).

`projectCost(project, projectResult)`: `equipmentCost` per equipment in project order with the project's card and the equipment's scrap % (`settingsOverride.scrapPct` ?? project), × qty; material rows merged by family × form × spec and fabrication rows by class × family (× qty, no basis); `equipmentTotal` = Σ equipment total × qty; project-scope lumps once, then project percentages of equipment total + lumps; `diagnostics` = `rateCardIssues(card)` then each equipment's cost diagnostics with `sourceId` = equipment id.

`rateCardIssues(card)`: a material row repeating an earlier family × form × spec, a fabrication row repeating class × family (`cost.rate-duplicate`) or an extra repeating an id (`cost.extra-duplicate`), warnings at `rateCard.<block>[i]`; the earlier row is the one used.

## 20. Quick-thickness helper (`helper/`, PRD §15, ADR-0088)

A preliminary ASME VIII-1 internal-pressure thickness for one element, written into the element as a `ThicknessHelperRecord` (DATA-MODEL §3). It is a sizing aid, loudly labelled preliminary: no nozzle reinforcement, external pressure, cone-junction reinforcement (Appendix 1-5), liquid head (the user adds it to P), MDMT, VIII-2 or EN 13445. The forms below are the standard published ones; the code text is paywalled, so Review issue "Review: quick-thickness formulas and paragraph labels against ASME VIII-1" asks a human to check them and the paragraph labels (which move between editions) against the edition in force.

### 20.1 Formulas (`quickThickness`, `thicknessHelperGeometry`)

P design pressure MPa (gauge, > 0; 0 only with a practical minimum, §20.4), S allowable stress MPa, E joint efficiency (0 < E ≤ 1), CA corrosion allowance mm. Dimensions are in the corroded condition: on an ID basis the inside radius grows by CA (R = D/2 + CA, D + 2·CA, L + CA, r + CA); on an OD basis the outside dimension does not corrode and the outside forms apply (each equals the inside form with inside = outside − 2·t, which the tests check).

| Component (element) | ID basis | OD basis | Range check (warning `helper.out-of-range`) |
| --- | --- | --- | --- |
| cylinder (`shell`) | UG-27(c)(1): t = P·R/(S·E − 0.6·P) | Appendix 1-1(a)(1): t = P·Ro/(S·E + 0.4·P) | P ≤ 0.385·S·E and t ≤ R/2 (else Appendix 1-2) |
| hemispherical (`head-hemi`; `sphere-shell` labelled UG-27(d)) | UG-32(f): t = P·R/(2·S·E − 0.2·P) | Appendix 1-1(a)(2): t = P·Ro/(2·S·E + 0.8·P) | P ≤ 0.665·S·E and t ≤ 0.356·R (else Appendix 1-3) |
| 2:1 ellipsoidal (`head-ellip`) | UG-32(d): t = P·D/(2·S·E − 0.2·P) | Appendix 1-4(c), K = 1: t = P·Do·K/(2·S·E + 2·P·(K − 0.1)) | — |
| torispherical (`head-tori`) | Appendix 1-4(d): t = P·L·M/(2·S·E − 0.2·P), M = (3 + √(L/r))/4 | same, inside D = Do − 2·(t + CA), solved by fixed-point iteration (the defaults depend on t) | L/r ≤ 16 2/3 (end of the M table); L ≤ Do and r ≥ 3·t (UG-32(j)) |
| cone (`cone`) | UG-32(g): t = P·D/(2·cos α·(S·E − 0.6·P)) | Appendix 1-4(e): t = P·Do/(2·cos α·(S·E + 0.4·P)) | α ≤ 30° (else `helper.cone-angle`: Appendix 1-5(g) analysis) |

- Torispherical L and r are the element's inside crown and knuckle radii, defaults L = D and r = 0.06·D of the inside diameter (as §2). The general Appendix 1-4(d) form is used for every proportion; the UG-32(e) shortcut 0.885·P·L/(S·E − 0.1·P) for L = D, r = 0.06·D differs from it by 0.04 %.
- Cone: D is the larger end; `thicknessHelperGeometry` takes α = atan(|D1 − D2|/2 ÷ height) from the element. Flat heads, skirts, girth flanges and spools are `helper.element-unsupported`.
- Then t_p = max(t, 1.5 mm) (UG-16(b), exclusive of CA); required = (t_p + CA) ÷ (1 − m) with m the mill under-tolerance (fraction, default 0; 0.125 for pipe-made shells is the UI's choice); selected = the smallest plate of `plateSeriesMm` ≥ required (10⁻⁹ mm slack), above the series required rounded up to 0.1 mm with `helper.plate-series-exceeded`, an empty series rounds up to 0.1 mm.
- The record: `component`, `method` (the paragraph label above), P, T, S, E, CA, `requiredThickness` (incl. CA and mill tolerance, before rounding), `selectedThickness`, `calcLine` (the whole calculation with the numbers substituted, KERNEL §11, ending "Preliminary (PRD §15), not a design calculation."). The result also returns `formulaThicknessMm`, `stressMPa`, `stressBasis` and `diagnostics`; an input error (`helper.input-invalid`, `-cone-angle-missing`, `-pressure-too-high` when a denominator is ≤ 0, an S lookup miss) gives diagnostics and no record. `applyThicknessHelper(element, record)` returns the element with `thickness` = selected and `thicknessFromHelper` = record (the report appendix prints `calcLine`, §19.3).

### 20.2 Allowable stress (`allowableStress`, `stressSpecs`)

S is typed (`{ mpa }`) or looked up (`{ spec, dataset? }`, default `stress.sec2d-small`) through the dataset resolver, so pack/library/project overrides (the allowable stress table of the data book) apply. Rows of the spec (key normalisation: case and spaces ignored) with a numeric `tempC` (the upper bound of the printed row) define S(T) piecewise linearly; at or below the lowest bound S is that row's value; above the highest bound there is no value (`helper.stress-above-table`, type S). A row without `tempC` (`RT`, whose bound the source does not state) is used only when the spec has no numeric rows; otherwise the lowest numeric row governs below it, which is conservative whenever S falls with temperature. The basis names the spec, temperature, dataset version, the row(s) and any override layer. The lookup reads `rows()`, so it does not enter `used()`: the S used is persisted in the record itself. The S table rows' verification is open (oet-datasets #20); the helper works with a typed S.

### 20.3 In the app (ADR-0089)

The Elements thickness cell has a calculator button (Alt+Enter on the cell) for the element types `thicknessHelperGeometry` accepts. The dialog gathers P, T, S (table spec or typed), E, CA and the wall tolerance (plate 0, pipe 12.5 %, typed), calls `quickThickness` with the project's `plateSeriesMm` and the dataset resolver the evaluation uses (built-in ← pack ← library ← project overrides), and on Apply writes `applyThicknessHelper` as one undo step. The record stays the only persisted trace; a changed thickness or formula dimension drops it (ADR-0089). The allowable stresses are a table of the data book (`stress.sec2d-small`).

### 20.4 Preliminary thickness of a whole equipment (`preliminaryThickness`, ADR-0138)

`Equipment.design` holds the datasheet conditions: pressure MPa gauge (0 = atmospheric), temperature °C, full vacuum yes or no, the tube side's own pressure and temperature, joint efficiency (omitted: 0.85) and corrosion allowance (omitted: 3 mm for carbon and low-alloy steel, 0 for the rest). A thickness is **open** when it carries `autoThickness`, or when it is 0 on an equipment that has `design`. `preliminaryThickness(ctx, equipment)` fills the open ones and returns the equipment and the reasons for what stays open; a typed thickness is never touched.

- **Shells, channel barrels, dished heads, cones, spheres**: `quickThickness` (§20.1) with S of the plate at the design temperature, and `minimumMm` below. An exchanger's channel, and its rear head when that is on the tube side (§6.6), take the tube-side conditions.
- **Practical minimum** (`practicalMinimumMm`), CA included: carbon and low-alloy steel max(6, D/1000 + 1.5 + CA), with 2.5 instead of 1.5 from D 2400 mm; other materials 3 mm, and above D 1500 max(3, D/1000 + 2.5 + CA). An upright vessel longer than 5 × its diameter: 8 mm instead of 6 or 3. The 6 and 8 mm include up to 3 mm of CA and grow with more. Source: a public engineering design basis for static equipment (Indian refinery tender, 2020, section 3.2).
- **S of a plate** (`preliminaryStressSpec`): the same name in the stress table; a dual grade (304/304L) takes the lower of its two grades at that temperature; Gr.70N takes Gr.70. No row, or a temperature above the last one: the thickness stays open and the message names the material. At pressure 0 S is not needed: the practical minimum decides.
- **High-alloy plate** may also be 3, 4 or 5 mm when the project's plate series starts above that.
- **Flat cover of an exchanger**: 3 × the thickness of the barrel it closes (the seed of §6.1), next plate. A flat head of a vessel stays open. **Skirt**: as the first shell, at least 6 mm; a skirt flush with the shell OD stays flush.
- **Tank courses** (`tankCourseThicknessMm`, API 650 one-foot method with the fixed stress of Appendix A): t = 4.9·D·(H − 0.3)·G/(E·145) + CA, D and H in m, H from the bottom of the course to the top of the shell, G = max(1, liquid density/1000), E 0.85; when a course then needs plate above 13 mm all courses are done with E 1.0. Minimum 6 mm below D 36 m, 8 mm to 60 m, 10 mm above. Bottom and roof are not worked out.
- **Full vacuum** (`helper/vacuum.ts`, ADR-0143), P = 0.101325 MPa outside, for steel up to 315 °C; the thicker of this, the inside pressure and the practical minimum counts. No stiffening rings.
  - Cylinder: collapse pressure ÷ 3 ≥ P. Collapse = max(2.42·E/(1 − ν²)^(3/4)·(t/D)^2.5 / (L/D − 0.45·√(t/D)), 2·E/(1 − ν²)·(t/D)³): Windenburg and Trilling for a short one, and the cylinder without end. D outside, ν 0.3, t without CA. L = all shells, cones and barrels between the heads + the straight flange and a third of the depth of each head; in an exchanger the shell and each channel are taken apart (the tubesheets hold them). A cone counts as a cylinder of its larger diameter.
  - Head, sphere: t = R·√(P/(0.0625·E)) + CA, R outside: Do/2 for a hemisphere or sphere, 0.9·Do for 2:1 ellipsoidal, crown radius + t for torispherical.
  - E = 174 000 MPa for every steel: the lowest of the carbon, Cr-Mo and austenitic values at 316 °C in the public ASME B31.1 table (Engineering ToolBox, "Young's modulus"), so up to 4 % on the thick side when cold.
  - Checks: ID 2400, 7200 TL-TL, 2:1 heads, CA 3 → L 7600, 15.98 mm → 16 (heads 9.65 → 10). Published code calculation 48 in × 119.259 in at 15 psi: 0.225 in, ours within 2 %; its 2:1 head 0.127 in, ours 3 % less. Published test (PVP2022-78354, model 32): collapse at 107 psi, formula 119.
  - Info `preliminary.vacuum-rings` when it decides a shell; warning `preliminary.vacuum` where it is not worked out (hotter, or not steel).
- **Not included**, each with a warning where it applies: jacket pressure, stored bulk material; tanks above D 61 m, 18 kPa or 93 °C. Never included: liquid head, wind, earthquake, nozzle loads.

`settlePreliminaryThickness(ctx, before, after)` runs after every edit: a filled thickness that was typed over, or set in the thickness window, loses `autoThickness`; the rest is filled again. The evaluation uses the stored thicknesses and only adds the messages of `preliminaryThickness`. `designInUse(ctx, equipment)` gives the joint efficiency and corrosion allowance that count when none was typed.

A size may still be open (ADR-0140): a tube length, tank diameter or course height of 0 means not given yet. The equipment then gets the error `evaluate.size-missing`; its thicknesses stay open and its weight is not complete.

### 20.5 Weights stated by others (`compareStated`, ADR-0139)

`Equipment.statedWeights`: the weight in the client's datasheet and in the vendor's bid, kg per unit, and the weight of ours they are compared with (`basis`, omitted: fabrication, allowance included). `difference` = (stated − ours) ÷ ours. Beyond ±10 % the equipment gets the warning `stated.difference`. They never change a weight.

## 21. Catalogue and missed-item check (`catalogue/`, ADR-0137)

`CATALOGUE` lists 81 attachments and internals in seven groups. Each says on which kinds of equipment it is found (`vessel`, `column`, `reactor`, `exchanger`, `tank`), how it is entered (`entries`) and, for some, when it is usual.

- `catalogueKind(e)`: from the body; a vessel is a `column` when it has trays or packing, or when it is upright and its shells are together at least 6 × the inside diameter long. Custom items have none.
- `hasCatalogueItem(e, item)`: a part of `entries` is on the equipment, a row of that kind exists, or `found(e)` says it is entered in its own table.
- `usualItems(e)`: the items whose rule holds, each `included` (on the equipment, or marked so), `not-needed` (marked) or `open`. `Equipment.itemMarks` holds the marks. Nothing here changes a weight.
