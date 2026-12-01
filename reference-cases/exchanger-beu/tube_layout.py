"""Tube layout on the tubesheet face, written from the rules in docs/KERNEL.md §6.2 for the exchanger hand
calculations (exchanger-beu, exchanger-aes). Plain Python, no kernel import.

Coordinates: origin on the shell axis, y up (towards the inlet nozzle and impingement plate), mm.

- Centre limit Rc = (OTL - OD)/2; a tube centre (x, y) is kept when x^2 + y^2 <= Rc^2.
- Lattice (TEMA RCB-2.4, crossflow vertical): 30 deg rows along x, a = p, rows b = p*sqrt(3)/2 apart, odd rows
  shifted a/2; 90 deg a = b = p, no shift.
- Lanes: even passes -> horizontal centre lane + passes/2 - 1 vertical lanes at x = -Rc + i*2Rc/(passes/2).
  Half width (centre exclusion) = lane/2 + OD/2, lane = 16 mm clear (DEFAULT_TUBE_LAYOUT); U-tubes: the centre lane
  is the bend lane, half width max(lane/2 + OD/2, 1.5*OD).
- Each lane-bounded compartment has its own lattice: rows start a half width from the lane centre line and go
  away from it; where unbounded the lattice is centred on the axis (offset + k*step); a band bounded on both
  sides is anchored at its low edge. Odd rows (counted from the anchor) are shifted a/2.
- Impingement plate (width w, thickness t): top on the chord of width w of the OTL circle,
  y_top = sqrt((OTL/2)^2 - (w/2)^2); centres above y_cut = y_top - t - OD/2 are removed.
- U-tubes keep only legs paired (x, y) <-> (x, -y) across the bend lane; bend radius = y.
"""
from math import ceil, inf, isfinite, sqrt

LANE_MM = 16.0  # clear pass-partition lane (KERNEL §6.2 default)
R_MIN_FACTOR = 1.5  # smallest U-bend radius / OD
EPS = 1e-9


def lanes(otl, od, passes, u_tube):
    rc = (otl - od) / 2
    half = LANE_MM / 2 + od / 2
    out = []  # (axis, offset, half width)
    if passes <= 1:
        return out
    if passes % 2 == 0:
        out.append(('h', 0.0, max(half, R_MIN_FACTOR * od) if u_tube else half))
        bands = passes // 2
    else:
        bands = passes
    for i in range(1, bands):
        out.append(('v', -rc + i * 2 * rc / bands, half))
    return out


def _positions(lo, hi, step, limit, offset):
    """Positions along one axis inside [lo, hi] and [-limit, limit] (anchoring rules above)."""
    if not isfinite(lo) and not isfinite(hi):
        k = ceil((-limit - offset) / step - EPS)
        out = []
        while offset + k * step <= limit + EPS:
            out.append(offset + k * step)
            k += 1
        return out
    out = []
    if isfinite(lo):  # anchored at the low edge
        v = lo + offset
        while v <= min(hi, limit) + EPS:
            out.append(v)
            v += step
    else:  # anchored at the high edge, going down
        v = hi - offset
        while v >= max(lo, -limit) - EPS:
            out.append(v)
            v -= step
    return out


def layout(otl, od, pitch, layout_deg, passes, u_tube, impingement=None):
    """Returns dict(holes=[(x, y)], tubes, bend_radii) for a 30 or 90 deg layout."""
    if layout_deg == 30:
        a, b, shifted = pitch, pitch * sqrt(3) / 2, True
    elif layout_deg == 90:
        a, b, shifted = pitch, pitch, False
    else:
        raise ValueError('only 30 and 90 deg are used by these cases')
    rc = (otl - od) / 2
    ls = lanes(otl, od, passes, u_tube)
    cut = None
    if impingement:
        w, t = impingement
        cut = sqrt((otl / 2) ** 2 - (min(w, otl) / 2) ** 2) - t - od / 2

    h = [l for l in ls if l[0] == 'h']
    y_bands = [(h[0][1] + h[0][2], inf), (-inf, h[0][1] - h[0][2])] if h else [(-inf, inf)]
    x_bands, left = [], -inf
    for _, off, half in sorted((l for l in ls if l[0] == 'v'), key=lambda l: l[1]):
        x_bands.append((left, off - half))
        left = off + half
    x_bands.append((left, inf))

    holes = []
    for y_lo, y_hi in y_bands:
        for x_lo, x_hi in x_bands:
            rows = _positions(y_lo, y_hi, b, rc, 0.0)
            for i, y in enumerate(rows):
                if not isfinite(y_lo) and not isfinite(y_hi):
                    odd = round(abs(y) / b) % 2 == 1  # centred lattice: parity from the axis
                else:
                    odd = i % 2 == 1  # anchored lattice: parity from the anchor row
                off = a / 2 if shifted and odd else 0.0
                for x in _positions(x_lo, x_hi, a, rc, off):
                    if x * x + y * y > rc * rc + EPS:
                        continue
                    if cut is not None and y > cut + EPS:
                        continue
                    holes.append((round(x, 9), round(y, 9)))
    radii = []
    if u_tube:
        pts = set(holes)
        holes = [p for p in holes if (p[0], round(-p[1], 9)) in pts]
        radii = [y for _, y in holes if y > 0]
    return {
        'holes': holes,
        'tubes': len(holes) // 2 if u_tube else len(holes),
        'bend_radii': radii,
        'rc': rc,
        'lanes': ls,
        'cut': cut,
    }
