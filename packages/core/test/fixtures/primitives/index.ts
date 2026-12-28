// All per-kind primitive fixtures (docs/TESTING.md §3), one array per KERNEL §1 kind.
import type { PrimitiveKind } from '../../../src/index';
import { annulus } from './annulus';
import { bar } from './bar';
import { cone } from './cone';
import { cylinder } from './cylinder';
import { extrude } from './extrude';
import { head } from './head';
import { helicoid } from './helicoid';
import { pipe } from './pipe';
import { plateCircle } from './plate-circle';
import { platePolygon } from './plate-polygon';
import { plateRect } from './plate-rect';
import { area, fixed, volume } from './rates';
import { revolve } from './revolve';
import { section } from './section';
import { sphereZone } from './sphere-zone';
import { torus } from './torus';
import { tube } from './tube';
import type { PrimitiveFixture } from './types';

export type { PrimitiveFixture } from './types';

export const PRIMITIVE_FIXTURES: Record<PrimitiveKind, PrimitiveFixture[]> = {
  'plate-rect': plateRect,
  'plate-circle': plateCircle,
  'plate-polygon': platePolygon,
  annulus,
  cylinder,
  cone,
  'sphere-zone': sphereZone,
  torus,
  revolve,
  extrude,
  pipe,
  tube,
  section,
  fixed,
  area,
  volume,
  bar,
  head,
  helicoid,
};
