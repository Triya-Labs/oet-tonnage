import { SphereQuickStart } from '../../builders/SphereQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'sphere',
  labelKey: 'template.sphere.label',
  order: 80,
  produces: ['sphere'],
  groupMatch: /sphere/i,
  Form: ({ kindSwitch }) => <SphereQuickStart kindSwitch={kindSwitch} />,
});
