import { TankQuickStart } from '../../builders/TankQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'tank',
  labelKey: 'quickstart.kind.tank',
  order: 40,
  produces: ['tank'],
  groupMatch: /tank/i,
  Form: ({ kindSwitch }) => <TankQuickStart kindSwitch={kindSwitch} />,
});
