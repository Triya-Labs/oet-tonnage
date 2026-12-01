// The default builder registry (docs/KERNEL.md §16.2, §16.6). Kept apart from builders.ts so the section
// builders can import the shared builder types without a cycle.
import { attachmentsBuilder, supportsBuilder, type Builders } from './builders';
import { elementStackBodyBuilder } from './elements';
import { insulationBuilder } from './insulation';
import { internalsBuilder } from './internals';
import { liningBuilder } from './lining';
import { nozzleBuilder } from './nozzles';
import { pipingBuilder } from './piping';
import { platformsBuilder } from './platforms';

/**
 * The builders the kernel ships: element-stack body (custom lumps included), nozzles, supports (part
 * instances: saddles, skirts, legs…), internals (trays, packing, demisters, parts; ADR-0027), platforms,
 * insulation, attachments, piping (coils, limpets, runs; ADR-0040). lining (ADR-0041).
 */
export const DEFAULT_BUILDERS: Readonly<Builders> = Object.freeze({
  body: elementStackBodyBuilder,
  nozzles: nozzleBuilder,
  supports: supportsBuilder,
  internals: internalsBuilder,
  piping: pipingBuilder,
  platforms: platformsBuilder,
  insulation: insulationBuilder,
  lining: liningBuilder,
  attachments: attachmentsBuilder,
});
