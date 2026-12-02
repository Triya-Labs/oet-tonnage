// The top bar's Package menu (PRD §18, §21): export, import, and link the open project to a local file.
import { ChevronDown, Link2, Package } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../app/i18n';
import { useProjectStore } from '../store/project';
import { canLinkFiles, projectFiles, useProjectFilesStore } from '../store/projectFiles';
import { usePackageDialogs } from './dialogs';
import { linkOpenProject } from './link';
import styles from './PackageMenu.module.css';

interface Item {
  key: string;
  label: string;
  disabled?: boolean;
  title?: string;
  onSelect: () => void;
}

export function PackageMenu() {
  const hasProject = useProjectStore((s) => s.history !== null);
  const link = useProjectFilesStore((s) => s.record?.link);
  const openDialog = usePackageDialogs((s) => s.openDialog);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const supported = canLinkFiles();

  const items: Item[] = [
    {
      key: 'export',
      label: t('package.export'),
      disabled: !hasProject,
      onSelect: () => openDialog('export'),
    },
    { key: 'import', label: t('package.import'), onSelect: () => openDialog('import') },
    { key: 'compare', label: t('compare.menu'), onSelect: () => openDialog('compare') },
    link
      ? {
          key: 'unlink',
          label: t('package.unlink'),
          title: t('package.linkedTo', { file: link.fileName }),
          onSelect: () => void projectFiles()?.unlink(),
        }
      : {
          key: 'link',
          label: t('package.link'),
          disabled: !hasProject || !supported,
          ...(supported ? {} : { title: t('package.linkUnsupported') }),
          onSelect: () => void linkOpenProject(),
        },
  ];

  const focusItem = (i: number) => {
    const buttons = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    if (!buttons?.length) return;
    buttons[(i + buttons.length) % buttons.length]?.focus();
  };

  useEffect(() => {
    if (!open) return;
    focusItem(0);
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const onMenuKey = (e: KeyboardEvent) => {
    const buttons = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
    ];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') focusItem(at + 1);
    else if (e.key === 'ArrowUp') focusItem(at - 1);
    else if (e.key === 'Home') focusItem(0);
    else if (e.key === 'End') focusItem(-1);
    else if (e.key === 'Escape') {
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === 'Tab') setOpen(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className={styles.wrap}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={link ? t('package.menuLinkedTitle', { file: link.fileName }) : t('package.menuTitle')}
        data-linked={link ? 'true' : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {link ? <Link2 aria-hidden="true" /> : <Package aria-hidden="true" />}
        {t('package.menu')}
        <ChevronDown aria-hidden="true" className={styles.chevron} />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t('package.menu')}
          className={styles.menu}
          onKeyDown={onMenuKey}
        >
          {link && (
            <p className={styles.linked} title={link.fileName}>
              {t('package.linkedTo', { file: link.fileName })}
            </p>
          )}
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={styles.item}
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
          {!supported && !link && <p className={styles.note}>{t('package.linkUnsupported')}</p>}
        </div>
      )}
    </div>
  );
}
