// units/: quantities, SI storage units and display conversion (docs/KERNEL.md §13.1, PRD §20).
// Storage is SI as the kernel uses it (lengths in mm, areas m², volumes m³, masses kg). Conversion
// happens only here, at display/parse time; the rest of the kernel never converts.

import type { UnitSystem } from '../model/scalars';

/**
 * Quantities the UI and reports display. The first eight are the settings `RoundingQuantity` values;
 * `linearMass` (kg/m: sections, coils, handrails) and `arealMass` (kg/m²: tray decks, platform
 * gratings, cladding) are display-only and use the `units/` default rounding.
 */
export const QUANTITIES = [
  'thickness',
  'length',
  'area',
  'volume',
  'density',
  'linearMass',
  'arealMass',
  'itemMass',
  'totalMass',
  'summaryMass',
] as const;
export type Quantity = (typeof QUANTITIES)[number];

/** Physical dimension of a quantity; units are interchangeable within a dimension. */
export type Dimension = 'length' | 'area' | 'volume' | 'density' | 'linearMass' | 'arealMass' | 'mass';

const INCH_MM = 25.4;
const FOOT_M = 0.3048;
const POUND_KG = 0.45359237;

/**
 * Exact conversion factors, each expressed in the SI storage unit of its dimension (KERNEL §13.1):
 * length → mm, area → m², volume → m³, mass → kg, mass rates → kg/m, kg/m², kg/m³.
 * Base definitions are exact (international inch, foot and pound, 1959); compound ones are derived.
 */
export const UNIT_FACTORS = {
  /** mm per inch (exact). */
  inch: INCH_MM,
  /** mm per foot = 12 × 25.4 (exact; written as the literal, since 12 × 25.4 is 304.79999… in doubles). */
  foot: 304.8,
  /** kg per pound (exact). */
  pound: POUND_KG,
  /** kg per short ton = 2000 lb. */
  shortTon: 2000 * POUND_KG,
  /** m² per square foot = 0.3048². */
  squareFoot: FOOT_M * FOOT_M,
  /** m³ per cubic foot = 0.3048³. */
  cubicFoot: FOOT_M * FOOT_M * FOOT_M,
  /** kg/m per lb/ft = 0.45359237 / 0.3048. */
  poundPerFoot: POUND_KG / FOOT_M,
  /** kg/m² per lb/ft² = 0.45359237 / 0.3048². */
  poundPerSquareFoot: POUND_KG / (FOOT_M * FOOT_M),
  /** kg/m³ per lb/ft³ = 0.45359237 / 0.3048³. */
  poundPerCubicFoot: POUND_KG / (FOOT_M * FOOT_M * FOOT_M),
} as const;

interface UnitDef {
  /** Label shown in headers and next to inputs. */
  label: string;
  /** SI storage value = display value × factor. */
  factor: number;
}

interface QuantityDef {
  dimension: Dimension;
  storage: string;
  metric: UnitDef;
  imperial: UnitDef;
}

const F = UNIT_FACTORS;

const DEFS: Record<Quantity, QuantityDef> = {
  thickness: {
    dimension: 'length',
    storage: 'mm',
    metric: { label: 'mm', factor: 1 },
    imperial: { label: 'in', factor: F.inch },
  },
  length: {
    dimension: 'length',
    storage: 'mm',
    metric: { label: 'mm', factor: 1 },
    imperial: { label: 'in', factor: F.inch },
  },
  area: {
    dimension: 'area',
    storage: 'm²',
    metric: { label: 'm²', factor: 1 },
    imperial: { label: 'ft²', factor: F.squareFoot },
  },
  volume: {
    dimension: 'volume',
    storage: 'm³',
    metric: { label: 'm³', factor: 1 },
    imperial: { label: 'ft³', factor: F.cubicFoot },
  },
  density: {
    dimension: 'density',
    storage: 'kg/m³',
    metric: { label: 'kg/m³', factor: 1 },
    imperial: { label: 'lb/ft³', factor: F.poundPerCubicFoot },
  },
  linearMass: {
    dimension: 'linearMass',
    storage: 'kg/m',
    metric: { label: 'kg/m', factor: 1 },
    imperial: { label: 'lb/ft', factor: F.poundPerFoot },
  },
  arealMass: {
    dimension: 'arealMass',
    storage: 'kg/m²',
    metric: { label: 'kg/m²', factor: 1 },
    imperial: { label: 'lb/ft²', factor: F.poundPerSquareFoot },
  },
  itemMass: {
    dimension: 'mass',
    storage: 'kg',
    metric: { label: 'kg', factor: 1 },
    imperial: { label: 'lb', factor: F.pound },
  },
  totalMass: {
    dimension: 'mass',
    storage: 'kg',
    metric: { label: 'kg', factor: 1 },
    imperial: { label: 'lb', factor: F.pound },
  },
  summaryMass: {
    dimension: 'mass',
    storage: 'kg',
    metric: { label: 't', factor: 1000 },
    imperial: { label: 'sh tn', factor: F.shortTon },
  },
};

/** Physical dimension of a quantity (KERNEL §13.1). */
export function dimensionOf(quantity: Quantity): Dimension {
  return DEFS[quantity].dimension;
}

/** SI storage unit of a quantity: mm, m², m³, kg/m³, kg/m, kg/m² or kg (KERNEL §13.1). */
export function storageUnit(quantity: Quantity): string {
  return DEFS[quantity].storage;
}

/** Display unit label for a quantity in a unit system, for table headers and inputs (KERNEL §13.1). */
export function unitLabel(quantity: Quantity, unitSystem: UnitSystem): string {
  return DEFS[quantity][unitSystem].label;
}

/** SI storage value → unrounded value in the display unit (e.g. mm → in, kg → t). KERNEL §13.1. */
export function toDisplay(si: number, quantity: Quantity, unitSystem: UnitSystem): number {
  return si / DEFS[quantity][unitSystem].factor;
}

/** Value in the display unit → SI storage value (e.g. in → mm, sh tn → kg). KERNEL §13.1. */
export function fromDisplay(shown: number, quantity: Quantity, unitSystem: UnitSystem): number {
  return shown * DEFS[quantity][unitSystem].factor;
}
