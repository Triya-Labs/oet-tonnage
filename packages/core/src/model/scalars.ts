// Shared scalar schemas and enumerations for the persisted model (docs/DATA-MODEL.md conventions).
import { z } from 'zod/v4';
import { UUID_PATTERN } from './ids';

/** Current persisted schema version of ProjectDoc and everything nested in it (DATA-MODEL §8). */
export const CURRENT_SCHEMA_VERSION = 5;

/** Id of an entity the app creates (project, equipment, element, row, snapshot…): canonical UUID. */
export const IdSchema = z.string().regex(UUID_PATTERN, 'Expected a canonical lowercase UUID');

/**
 * Reference to something authored outside the app or derived from another id: dataset rows, material
 * specs, presets, sections, packs, parts, derived line-item and primitive ids. Any non-empty string;
 * UUIDs qualify.
 */
export const RefSchema = z.string().min(1);

/** A label the user types (tag, mark, name). Non-empty. */
export const LabelSchema = z.string().min(1);

/** ISO 8601 date-time with `Z` or an offset, e.g. `2026-11-20T09:30:00+05:30`. */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

/** Semantic version `MAJOR.MINOR.PATCH` with optional pre-release/build. */
export const SemverSchema = z
  .string()
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/,
    'Expected a semver version like 1.0.0',
  );

/** Expression identifier (KERNEL §10 IDENT): input names, lookup-table value names. */
export const IdentifierSchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Expected an identifier');

/** Any finite number (NaN and ±Infinity are not valid JSON and never persisted). */
export const FiniteSchema = z.number().finite();
/** A length, area, volume, mass or density: finite and ≥ 0. Units per field (mm, m², m³, kg, kg/m³). */
export const NonNegSchema = z.number().finite().min(0);
/** Strictly positive finite number. */
export const PositiveSchema = z.number().finite().positive();
/** Count ≥ 0. */
export const CountSchema = z.number().int().min(0);
/** Count ≥ 1. */
export const PositiveCountSchema = z.number().int().min(1);
/**
 * A ratio stored as a fraction 0 … 1 (0.05 = 5 %). Every `*Pct` field and every matrix cell uses this,
 * whatever its name says; the UI shows percent.
 */
export const FractionSchema = z.number().finite().min(0).max(1);
/** Angle in degrees, 0 … 360. */
export const DegreesSchema = z.number().finite().min(0).max(360);

// ── Enumerations ────────────────────────────────────────────────────────────────────────────────

/** Line-item categories (DATA-MODEL §5); each lands in buckets through the rule matrix. */
export const CATEGORIES = [
  'pressure',
  'nozzle',
  'bolting',
  'support',
  'welded-internal',
  'welded-external',
  'coil',
  'piping',
  'lining',
  'tray',
  'packing',
  'platform',
  'insulation',
  'fireproofing',
  'loose',
  'liquid',
  'test-water',
  'anchor-bolt',
] as const;
export const CategorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof CategorySchema>;

/**
 * Rule-matrix rows: every category plus `tray-site`, the PRD §6 row for site-fitted trays (KERNEL §8
 * reads it for `tray` lines with `shopFitted: false`).
 */
export const RULE_ROWS = [...CATEGORIES, 'tray-site'] as const;
export const RuleRowSchema = z.enum(RULE_ROWS);
export type RuleRow = z.infer<typeof RuleRowSchema>;

/** The five reported weights (PRD §6). */
export const BUCKETS = ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro'] as const;
export const BucketSchema = z.enum(BUCKETS);
export type Bucket = z.infer<typeof BucketSchema>;
/** The weights in words, for messages and item names. */
export const BUCKET_WORDS: Readonly<Record<Bucket, string>> = {
  fabrication: 'fabricated',
  empty: 'empty',
  operating: 'operating',
  shopHydro: 'shop hydrotest',
  siteHydro: 'site hydrotest',
};

export const MATURITIES = ['datasheet', 'preliminary', 'detailed', 'vendor-verified'] as const;
export const MaturitySchema = z.enum(MATURITIES);
export type Maturity = z.infer<typeof MaturitySchema>;

/** Product forms (PRD §14). `fitting` covers B16.9 fittings (SA-234 WPB etc.). */
export const MATERIAL_FORMS = [
  'plate',
  'forging',
  'pipe',
  'tube',
  'fitting',
  'bolting',
  'section',
  'casting',
] as const;
export const MaterialFormSchema = z.enum(MATERIAL_FORMS);
export type MaterialForm = z.infer<typeof MaterialFormSchema>;

export const UnitSystemSchema = z.enum(['metric', 'imperial']);
export type UnitSystem = z.infer<typeof UnitSystemSchema>;

/** Which bucket flags a line has; `Record<Bucket, boolean>`. */
export const BucketFlagsSchema = z.object({
  fabrication: z.boolean(),
  empty: z.boolean(),
  operating: z.boolean(),
  shopHydro: z.boolean(),
  siteHydro: z.boolean(),
});
export type BucketFlags = z.infer<typeof BucketFlagsSchema>;

/** Per-item bucket override: only the flags that differ from the rule matrix. */
export const BucketOverrideSchema = BucketFlagsSchema.partial();
export type BucketOverride = z.infer<typeof BucketOverrideSchema>;

/** True when `values` is strictly ascending. */
export function strictlyAscending(values: readonly number[]): boolean {
  return values.every((v, i) => i === 0 || v > values[i - 1]!);
}
