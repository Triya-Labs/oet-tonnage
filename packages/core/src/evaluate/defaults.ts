// The default builder registry (docs/KERNEL.md §16.2, §16.6). Kept apart from builders.ts so the section
// builders can import the shared builder types without a cycle.
import { attachmentsBuilder, internalsBuilder, supportsBuilder, type Builders } from './builders';
import { elementStackBodyBuilder } from './elements';
import { insulationBuilder } from './insulation';
import { nozzleBuilder } from './nozzles';

/**
 * The builders the kernel ships: element-stack body (custom lumps included), nozzles, supports (part
 * instances: saddles, skirts, legs…), internals of kind `part`, insulation, attachments. Sections without one
 * report their rows `evaluate.builder-missing`.
 */
export const DEFAULT_BUILDERS: Readonly<Builders> = Object.freeze({
  body: elementStackBodyBuilder,
  nozzles: nozzleBuilder,
  supports: supportsBuilder,
  internals: internalsBuilder,
  insulation: insulationBuilder,
  attachments: attachmentsBuilder,
});
