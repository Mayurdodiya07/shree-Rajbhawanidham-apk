import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { TriangleAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../utils/format';
import { Spinner } from './index';

const SIZES = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl', xl: 'max-w-6xl' };

/**
 * Page scroll lock shared by every open modal. A counter (not "remember the previous value") so overlapping modals
 * - a form with a confirm dialog on top, or one closing while another opens - can never leave the page stuck without
 * a scrollbar after they are all closed.
 */
let openModals = 0;
const lockScroll = () => {
  openModals += 1;
  document.body.style.overflow = 'hidden';
};
const unlockScroll = () => {
  openModals = Math.max(0, openModals - 1);
  if (openModals === 0) document.body.style.overflow = '';
};

export default function Modal({ open, onClose, title, subtitle, size = 'md', footer, children, closeOnBackdrop = false }) {
  // scroll lock depends only on `open`, so a new onClose function on re-render does not unlock / relock the page
  useEffect(() => {
    if (!open) return undefined;
    lockScroll();
    return unlockScroll;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="fade-in absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={closeOnBackdrop ? onClose : undefined} />
      <div className={cx('fade-in relative flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl', SIZES[size])}>
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn -mr-2 -mt-1" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 sm:rounded-b-2xl">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel, loading, danger = true }) {
  const { t } = useTranslation();
  return (
    <Modal
      open={open}
      onClose={loading ? undefined : onClose}
      size="sm"
      title={
        <span className="flex items-center gap-2">
          <span className={cx('inline-flex h-8 w-8 items-center justify-center rounded-full', danger ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600')}>
            <TriangleAlert className="h-4 w-4" />
          </span>
          {title || t('common.confirmDeleteTitle')}
        </span>
      }
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={loading}>
            {t('common.cancel')}
          </button>
          <button type="button" className={cx('btn', danger ? 'btn-danger' : 'btn-primary')} onClick={onConfirm} disabled={loading}>
            {loading && <Spinner className="h-4 w-4" />}
            {confirmLabel || t('common.delete')}
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-600">{message}</p>
    </Modal>
  );
}
