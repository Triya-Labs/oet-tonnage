// The three-pane workbench (PRD §22, docs/UI-DESIGN.md §2): project tree · equipment editor · live
// panel. M0 renders the empty shell only; content arrives with the M3 items.
import { useEffect } from 'react';
import { useUiStore } from '../store/ui';
import { EquipmentEditor } from './EquipmentEditor';
import { LivePanel } from './LivePanel';
import { ProjectTree } from './ProjectTree';
import { TopBar } from './TopBar';
import styles from './Workbench.module.css';

export const LIVE_PANEL_ID = 'live-panel';

export function Workbench() {
  const livePanelOpen = useUiStore((s) => s.livePanelOpen);
  const setLivePanelOpen = useUiStore((s) => s.setLivePanelOpen);

  useEffect(() => {
    if (!livePanelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLivePanelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [livePanelOpen, setLivePanelOpen]);

  return (
    <div className={styles.workbench} data-live-open={livePanelOpen}>
      <TopBar className={styles.topbar} />
      <ProjectTree className={styles.tree} />
      <EquipmentEditor className={styles.editor} />
      <LivePanel id={LIVE_PANEL_ID} className={styles.live} />
      {livePanelOpen && (
        <div className={styles.scrim} aria-hidden="true" onClick={() => setLivePanelOpen(false)} />
      )}
    </div>
  );
}
