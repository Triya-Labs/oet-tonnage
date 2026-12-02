import { VesselQuickStart } from '../../builders/VesselQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'vessel',
  labelKey: 'quickstart.kind.vessel',
  order: 10,
  produces: ['vessel-vertical', 'vessel-horizontal'],
  isDefault: true,
  Form: ({ kindSwitch }) => <VesselQuickStart kindSwitch={kindSwitch} />,
});
