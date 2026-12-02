// New-equipment dialog (PRD §8.1, §11, UI-DESIGN §4, ADR-0032, ADR-0081): the template picker on top, the chosen
// template's form below. Templates register themselves in `templates/registry.ts`; this file knows none of them.
import { useState } from 'react';
import { selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { TemplatePicker } from '../templates/TemplatePicker';
import { TEMPLATES, templateById, templateForGroup } from '../templates/registry';

/**
 * The quick-start dialog. It opens on the template that suits the sub-category (a group named like exchangers, kettles
 * or reboilers, tanks, stacks, KO drums or filters), else the default vessel form; the picker switches it.
 */
export function QuickStartDialog() {
  const target = useUiStore((s) => s.quickStart);
  const doc = useProjectStore(selectDoc);
  const group = doc?.subCategories.find((g) => g.id === (target?.subCategoryId ?? ''))?.name ?? '';
  const [id, setId] = useState(() => templateForGroup(group).id);
  const template = templateById(id) ?? templateForGroup(group);
  const { Form } = template;
  // `key`: switching templates starts the new form from its own defaults.
  return (
    <Form
      key={template.id}
      kindSwitch={<TemplatePicker value={template.id} onChange={setId} templates={TEMPLATES} />}
    />
  );
}
