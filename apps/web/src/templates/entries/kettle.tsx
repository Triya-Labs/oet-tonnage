import { ExchangerQuickStart } from '../../builders/ExchangerQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'kettle',
  labelKey: 'quickstart.kind.kettle',
  order: 30,
  produces: ['exchanger'],
  // Beats the exchanger template for a group named "Kettle exchangers".
  groupMatch: /kettle|reboiler/i,
  groupPriority: 1,
  Form: ({ kindSwitch }) => <ExchangerQuickStart kindSwitch={kindSwitch} template="kettle" />,
});
