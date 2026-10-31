import { useTranslation } from 'react-i18next';
import { cx } from '../../utils/format';
import { EmptyState } from './index';

/**
 * columns: [{ key, header, render?(row, index), className?, headerClassName?, align? }]
 */
export default function DataTable({ columns, rows, loading, rowKey = '_id', emptyAction, startIndex = 0 }) {
  const { t } = useTranslation();
  const showSkeleton = loading && rows.length === 0;

  return (
    <div className={cx('relative overflow-x-auto', loading && rows.length > 0 && 'opacity-60 transition-opacity')}>
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/80">
            {columns.map((c) => (
              <th
                key={c.key}
                className={cx(
                  'whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500',
                  c.align === 'right' && 'text-right',
                  c.align === 'center' && 'text-center',
                  c.headerClassName
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {showSkeleton &&
            Array.from({ length: 6 }).map((_, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.key} className="px-4 py-3.5">
                    <div className="h-4 animate-pulse rounded bg-slate-100" style={{ width: `${55 + ((i * 17 + c.key.length * 7) % 40)}%` }} />
                  </td>
                ))}
              </tr>
            ))}
          {!showSkeleton &&
            rows.map((row, i) => (
              <tr key={row[rowKey] ?? i} className="transition-colors hover:bg-slate-50/70">
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cx('px-4 py-3 align-middle text-slate-700', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.className)}
                  >
                    {c.render ? c.render(row, startIndex + i) : (row[c.key] ?? t('common.na'))}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
      {!loading && rows.length === 0 && <EmptyState action={emptyAction} />}
    </div>
  );
}
