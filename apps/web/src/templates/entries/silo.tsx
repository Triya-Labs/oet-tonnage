import { SiloQuickStart } from '../../builders/SiloQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'silo',
  labelKey: 'template.silo.label',
  order: 90,
  produces: ['silo'],
  // Beats the tank template for a group named "Silo tanks".
  groupMatch: /silo|hopper|\bbins?\b|bunker/i,
  groupPriority: 1,
  Form: ({ kindSwitch }) => <SiloQuickStart kindSwitch={kindSwitch} />,
});
