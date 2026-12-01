// The Elements tab with the liquids and hydrotest panel under it (ADR-0035: PRD §22 fixes the tab list, so
// liquids are part of the body tab, not a tenth tab).
import type { Equipment, EquipmentResult, ProjectDoc } from '@oet/tonnage-core';
import { ElementsTab } from './ElementsTab';
import { LiquidsPanel } from './LiquidsPanel';
import styles from './BodyTab.module.css';

export function BodyTab(props: { doc: ProjectDoc; equipment: Equipment; result: EquipmentResult | null }) {
  return (
    <div className={styles.root}>
      <div className={styles.elements}>
        <ElementsTab {...props} />
      </div>
      <LiquidsPanel {...props} />
    </div>
  );
}
