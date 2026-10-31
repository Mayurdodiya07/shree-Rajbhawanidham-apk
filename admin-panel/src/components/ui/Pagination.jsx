import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../utils/format';

const range = (page, total) => {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, page, page - 1, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (page >= total - 2) [total - 1, total - 2, total - 3].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push('…');
    out.push(p);
  });
  return out;
};

const NavBtn = ({ disabled, onClick, label, children }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    aria-label={label}
    title={label}
    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
  >
    {children}
  </button>
);

export default function Pagination({ meta, onPage, onLimit, limits = [10, 20, 50, 100] }) {
  const { t } = useTranslation();
  const { page, limit, total, totalPages } = meta;
  if (!total) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);

  return (
    <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-500">
        <span>{t('common.showing', { from, to, total })}</span>
        <label className="flex items-center gap-2">
          <span className="hidden sm:inline">{t('common.rowsPerPage')}</span>
          <select
            value={limit}
            onChange={(e) => onLimit(Number(e.target.value))}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-700 focus:border-brand-400 focus:outline-none"
          >
            {limits.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <nav className="flex items-center gap-1" aria-label="Pagination">
        <NavBtn disabled={page <= 1} onClick={() => onPage(1)} label={t('common.first')}>
          <ChevronsLeft className="h-4 w-4" />
        </NavBtn>
        <NavBtn disabled={page <= 1} onClick={() => onPage(page - 1)} label={t('common.prev')}>
          <ChevronLeft className="h-4 w-4" />
        </NavBtn>
        <div className="hidden items-center gap-1 sm:flex">
          {range(page, totalPages).map((p, i) =>
            p === '…' ? (
              <span key={`e${i}`} className="px-1.5 text-slate-400">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPage(p)}
                aria-current={p === page ? 'page' : undefined}
                className={cx(
                  'h-8 min-w-8 rounded-lg px-2 text-sm font-medium transition',
                  p === page ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                {p}
              </button>
            )
          )}
        </div>
        <span className="px-2 text-sm text-slate-500 sm:hidden">{t('common.page', { page, pages: totalPages })}</span>
        <NavBtn disabled={page >= totalPages} onClick={() => onPage(page + 1)} label={t('common.next')}>
          <ChevronRight className="h-4 w-4" />
        </NavBtn>
        <NavBtn disabled={page >= totalPages} onClick={() => onPage(totalPages)} label={t('common.last')}>
          <ChevronsRight className="h-4 w-4" />
        </NavBtn>
      </nav>
    </div>
  );
}
