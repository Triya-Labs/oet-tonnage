import { CompareDialog } from '../compare/CompareDialog';
import { usePackageDialogs } from './dialogs';
import { ExportDialog } from './ExportDialog';
import { ImportDialog } from './ImportDialog';

/** Mounts the open package dialog, if any. */
export function PackageDialogs() {
  const dialog = usePackageDialogs((s) => s.dialog);
  const close = usePackageDialogs((s) => s.closeDialog);
  if (dialog === 'export') return <ExportDialog onClose={close} />;
  if (dialog === 'import') return <ImportDialog onClose={close} />;
  if (dialog === 'compare') return <CompareDialog onClose={close} />;
  return null;
}
