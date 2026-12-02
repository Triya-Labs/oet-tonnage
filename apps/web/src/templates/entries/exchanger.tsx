import { ExchangerQuickStart } from '../../builders/ExchangerQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'exchanger',
  labelKey: 'quickstart.kind.exchanger',
  order: 20,
  produces: ['exchanger'],
  groupMatch: /exchanger/i,
  Form: ({ kindSwitch }) => <ExchangerQuickStart kindSwitch={kindSwitch} template="exchanger" />,
});
