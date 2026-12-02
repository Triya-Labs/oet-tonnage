import { ReactorQuickStart } from '../../builders/ReactorQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'reactor',
  labelKey: 'template.reactor.label',
  order: 85,
  produces: ['reactor'],
  groupMatch: /reactor|jacket|agitat/i,
  Form: ({ kindSwitch }) => <ReactorQuickStart kindSwitch={kindSwitch} />,
});
