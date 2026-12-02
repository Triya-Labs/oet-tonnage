// The Elements tab with the jackets (reactors, ADR-0086) and the liquids and hydrotest panel under it (ADR-0035:
// PRD §22 fixes the tab list, so jackets and liquids are part of the body tab, not extra tabs).
import type { Equipment, EquipmentResult, ProjectDoc } from '@oet/tonnage-core';
import { ElementsTab } from './ElementsTab';
import { JacketsPanel } from './JacketsPanel';
import { showsJackets } from './jackets';
import { LiquidsPanel } from './LiquidsPanel';
import styles from './BodyTab.module.css';

export function BodyTab(props: { doc: ProjectDoc; equipment: Equipment; result: EquipmentResult | null }) {
  return (
    <div className={styles.root}>
      <div className={styles.elements}>
        <ElementsTab {...props} />
      </div>
      {showsJackets(props.equipment) && <JacketsPanel {...props} />}
      <LiquidsPanel {...props} />
    </div>
  );
}
