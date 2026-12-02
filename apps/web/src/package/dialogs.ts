// Which package dialog is open (UI state only; nothing here is persisted).
import { create } from 'zustand';

export type PackageDialog = 'export' | 'import' | 'compare';

export const usePackageDialogs = create<{
  dialog: PackageDialog | null;
  openDialog: (d: PackageDialog) => void;
  closeDialog: () => void;
}>()((set) => ({
  dialog: null,
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
}));
