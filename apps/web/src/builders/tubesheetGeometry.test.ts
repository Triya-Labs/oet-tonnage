// Tubesheet preview helpers (ADR-0058): path data and the impingement plate position.
import { describe, expect, it } from 'vitest';
import { holesPath, impingementTop } from './tubesheetGeometry';

describe('holesPath', () => {
  it('draws one circle per hole as two arcs from its left edge', () => {
    // r = 5 at (10, 20): start (5, 20), arcs of diameter 10 there and back.
    expect(holesPath([{ x: 10, y: 20 }], 5)).toBe('M5 20a5 5 0 1 0 10 0a5 5 0 1 0 -10 0');
  });

  it('concatenates holes and is empty without any', () => {
    expect(holesPath([], 5)).toBe('');
    expect(
      holesPath(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        2,
      ).match(/M/g),
    ).toHaveLength(2);
  });
});

describe('impingementTop', () => {
  it('puts the top corners on the OTL circle', () => {
    // OTL 1000 → R 500; plate width 600 → half 300; top y = √(500² − 300²) = 400.
    expect(impingementTop(1000, 600)).toBeCloseTo(400, 9);
  });

  it('is null for a plate as wide as the circle', () => {
    expect(impingementTop(1000, 1000)).toBeNull();
    expect(impingementTop(1000, 1200)).toBeNull();
  });
});
