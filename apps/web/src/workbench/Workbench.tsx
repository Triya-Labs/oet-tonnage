// The three-pane workbench (PRD §22, docs/UI-DESIGN.md §2): project tree · equipment editor · live panel.
import { Suspense, lazy, useEffect } from 'react';
import { QuickStartDialog } from '../builders/QuickStartDialog';
import { ThicknessHelperDialog } from '../builders/ThicknessHelperDialog';
import { HomeScreen } from '../home/HomeScreen';
import { TourCard } from '../tour/TourCard';
import { LibraryDialog } from '../library/LibraryDialog';
import { PacksDialog } from '../packs/PacksDialog';
import { SettingsDialog } from '../settings/SettingsDialog';
import { HelpDialog } from '../help/HelpDialog';
import { selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { Notices } from '../package/Notices';
import { PackageDialogs } from '../package/PackageDialogs';
import { useCustomPartStore } from '../customparts/store';
import { usePartEditorStore } from '../parts/editorStore';
import { EquipmentEditor } from './EquipmentEditor';
import { LivePanel } from './LivePanel';
import { ProjectTree } from './ProjectTree';
import { TopBar } from './TopBar';
import styles from './Workbench.module.css';

export const LIVE_PANEL_ID = 'live-panel';

/** The part editor is code-split: it loads the first time a part is opened (size budget, web rules). */
const PartEditor = lazy(() => import('../parts/PartEditor'));
/** The data book loads the first time it is opened. */
const CatalogueDialog = lazy(() => import('../catalogue/CatalogueDialog'));
const EquipmentList = lazy(() => import('../list/EquipmentList'));
const DataBook = lazy(() => import('../databook/DataBook'));
const CustomPartSheet = lazy(() => import('../customparts/CustomPartSheet'));

/** Fields that keep their own text undo (Ctrl+Z inside an input edits the text, not the project). */
function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'range', 'color'].includes(target.type);
  }
  return false;
}

/** Ctrl/⌘+Z undo; Ctrl/⌘+Shift+Z and Ctrl+Y redo (ARCHITECTURE §5). */
function useUndoShortcuts() {
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextField(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) undo();
      else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);
}

export function Workbench() {
  const livePanelOpen = useUiStore((s) => s.livePanelOpen);
  const setLivePanelOpen = useUiStore((s) => s.setLivePanelOpen);
  const treeOpen = useUiStore((s) => s.treeOpen);
  const setTreeOpen = useUiStore((s) => s.setTreeOpen);
  const quickStart = useUiStore((s) => s.quickStart);
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const libraryOpen = useUiStore((s) => s.libraryOpen);
  const packsOpen = useUiStore((s) => s.packsOpen);
  const dataBookOpen = useUiStore((s) => s.dataBook !== null);
  const catalogueOpen = useUiStore((s) => s.catalogue !== null);
  const homeOpen = useUiStore((s) => s.homeOpen);
  const listOpen = useUiStore((s) => s.listOpen);
  const touring = useUiStore((s) => s.tourStep !== null);
  const hasProject = useProjectStore((s) => selectDoc(s) !== null);
  const partEditorOpen = usePartEditorStore((s) => s.session !== null);
  const customPartOpen = useCustomPartStore((s) => s.open !== null);
  const showList = hasProject && !homeOpen && listOpen;
  useUndoShortcuts();

  useEffect(() => {
    if (!livePanelOpen && !treeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setLivePanelOpen(false);
      setTreeOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [livePanelOpen, treeOpen, setLivePanelOpen, setTreeOpen]);

  return (
    <div
      className={styles.workbench}
      data-live-open={livePanelOpen}
      data-tree-open={treeOpen}
      data-list={showList || undefined}
    >
      <TopBar className={styles.topbar} />
      <ProjectTree className={styles.tree} />
      <Notices className={styles.notices} />
      {showList ? (
        <Suspense fallback={<main className={styles.editor} aria-busy="true" />}>
          <EquipmentList className={styles.editor} />
        </Suspense>
      ) : hasProject && !homeOpen ? (
        <EquipmentEditor className={styles.editor} />
      ) : (
        <HomeScreen className={styles.editor} />
      )}
      {/* The list has every item's weights itself; the panel is about one item. */}
      {!showList && <LivePanel id={LIVE_PANEL_ID} className={styles.live} />}
      {settingsOpen && <SettingsDialog />}
      <HelpDialog />
      {libraryOpen && <LibraryDialog />}
      {packsOpen && <PacksDialog />}
      {touring && hasProject && !homeOpen && <TourCard />}
      {quickStart && <QuickStartDialog key={quickStart.subCategoryId ?? ''} />}
      <ThicknessHelperDialog />
      {(livePanelOpen || treeOpen) && (
        <div
          className={styles.scrim}
          aria-hidden="true"
          onClick={() => {
            setLivePanelOpen(false);
            setTreeOpen(false);
          }}
        />
      )}
      <PackageDialogs />
      {dataBookOpen && (
        <Suspense fallback={null}>
          <DataBook />
        </Suspense>
      )}
      {catalogueOpen && (
        <Suspense fallback={null}>
          <CatalogueDialog />
        </Suspense>
      )}
      {customPartOpen && (
        <Suspense fallback={null}>
          <CustomPartSheet />
        </Suspense>
      )}
      {partEditorOpen && (
        <Suspense fallback={null}>
          <PartEditor />
        </Suspense>
      )}
    </div>
  );
}
