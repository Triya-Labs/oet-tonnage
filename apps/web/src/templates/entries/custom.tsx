import { CustomQuickStart } from '../../builders/CustomQuickStart';
import { defineTemplate } from '../types';

export default defineTemplate({
  id: 'custom',
  labelKey: 'template.custom.label',
  order: 100,
  produces: ['custom'],
  Form: ({ kindSwitch }) => <CustomQuickStart kindSwitch={kindSwitch} />,
});
