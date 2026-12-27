// Snapshots and the project document (docs/DATA-MODEL.md §1, §7).
import { z } from 'zod/v4';
import { EquipmentSchema } from './equipment';
import { EquipmentResultSchema } from './lines';
import { PackRefSchema, PartSchema, SizeTableSchema } from './parts';
import {
  CURRENT_SCHEMA_VERSION,
  IdSchema,
  IsoDateTimeSchema,
  LabelSchema,
  PositiveCountSchema,
  UnitSystemSchema,
} from './scalars';
import {
  DatasetOverrideSchema,
  EngineerProfileSchema,
  MaterialSpecSchema,
  ProjectSettingsSchema,
} from './settings';

/** `sha256-` + 64 lowercase hex digits. */
export const ContentHashSchema = z.string().regex(/^sha256-[0-9a-f]{64}$/, 'Expected sha256-<64 hex>');

/** An issued revision: frozen inputs, resolved data and outputs (PRD §17). Immutable once written. */
export const SnapshotSchema = z.object({
  id: IdSchema,
  equipmentId: IdSchema,
  rev: LabelSchema,
  reason: z.string().optional(),
  issuedAt: IsoDateTimeSchema,
  preparedBy: EngineerProfileSchema,
  appVersion: LabelSchema,
  /** Schema version the snapshot was issued under. */
  schemaVersion: PositiveCountSchema,
  /** Dataset name → version. */
  datasetVersions: z.record(z.string().min(1), z.string().min(1)),
  inputs: EquipmentSchema,
  resolved: z.object({
    settings: ProjectSettingsSchema,
    parts: z.array(PartSchema),
    datasetRows: z.record(z.string(), z.unknown()),
  }),
  result: EquipmentResultSchema,
  /** Hash of the canonical JSON of { inputs, resolved, result } (snapshots/, ROADMAP M1.11). */
  contentHash: ContentHashSchema,
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

export const SubCategorySchema = z.object({
  id: IdSchema,
  name: LabelSchema,
  order: z.number().int(),
});
export type SubCategory = z.infer<typeof SubCategorySchema>;

/** The persisted project (DATA-MODEL §1). Validated on every read after `migrate()`. */
export const ProjectDocSchema = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id: IdSchema,
  name: LabelSchema,
  client: z.string().optional(),
  enquiryNo: z.string().optional(),
  jobNo: z.string().optional(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  /** Display only; storage is always SI. */
  unitSystem: UnitSystemSchema,
  subCategories: z.array(SubCategorySchema),
  settings: ProjectSettingsSchema,
  equipment: z.array(EquipmentSchema),
  /** Project-scoped copies (from imports or one-offs). */
  scoped: z.object({
    parts: z.array(PartSchema),
    datasetOverrides: z.array(DatasetOverrideSchema),
    specs: z.array(MaterialSpecSchema),
    packs: z.array(PackRefSchema),
    /** Own support sizes used in this project only (schema v5, ADR-0123). */
    sizeTables: z.array(SizeTableSchema).optional(),
  }),
  snapshots: z.array(SnapshotSchema),
  /** e.g. "{PROJ}-{AREA}-{TAG}-WT-{REV}". */
  docNumberPattern: z.string(),
  notes: z.string().optional(),
});
export type ProjectDoc = z.infer<typeof ProjectDocSchema>;
