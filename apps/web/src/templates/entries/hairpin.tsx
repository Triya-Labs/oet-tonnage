import { HairpinQuickStart } from '../../builders/HairpinQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'hairpin',
  labelKey: 'template.hairpin.label',
  order: 95,
  produces: ['hairpin'],
  groupMatch: /hairpin|double.?pipe/i,
  // "Hairpin exchangers" also matches the exchanger template; the hairpin wins.
  groupPriority: 1,
  Form: ({ kindSwitch }) => <HairpinQuickStart kindSwitch={kindSwitch} />,
});
