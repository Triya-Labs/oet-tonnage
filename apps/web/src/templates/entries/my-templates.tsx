import { UserTemplateQuickStart } from '../user/UserTemplateQuickStart';
import { defineTemplate } from '../types';

// What it creates depends on the saved template, so `produces` is empty (the registry test covers built-in types).
export default defineTemplate({
  id: 'my-templates',
  labelKey: 'template.mine.label',
  order: 110,
  produces: [],
  Form: ({ kindSwitch }) => <UserTemplateQuickStart kindSwitch={kindSwitch} />,
});
