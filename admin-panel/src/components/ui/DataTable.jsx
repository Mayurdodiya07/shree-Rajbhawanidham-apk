import { useTranslation } from 'react-i18next';
import { cx } from '../../utils/format';
import { EmptyState } from './index';

const INDEX_KEY = '__n';
const ACTIONS_KEY = '__actions';

/**
 * columns: [{ key, header, render?(row, index), className?, headerClassName?, align?, mobile? }]
 *
 * From lg up this is a normal table. Below lg (phones and tablets, where the sidebar is a drawer) each row becomes a card: the first data column is the card title,
 * the actions column sits beside it, and every other column is a label / value pair underneath.
 * `mobile: false` on a column leaves it out of the card (it still shows in the table).
 */
export default function DataTable({ columns, rows, loading, rowKey = '_id', emptyAction, startIndex = 0 }) {
  const { t } = useTranslation();
  const showSkeleton = loading && rows.length === 0;
  const cell = (c, row, i) => (c.render ? c.render(row, startIndex + i) : (row[c.key] ?? t('common.na')));

  const indexCol = columns.find((c) => c.key === INDEX_KEY);
  const actionsCol = columns.find((c) => c.key === ACTIONS_KEY);
  const dataCols = columns.filter((c) => c.key !== INDEX_KEY && c.key !== ACTIONS_KEY && c.mobile !== false);
  const [titleCol, ...detailCols] = dataCols;

  return (
    <div className={cx('relative', loading && rows.length > 0 && 'opacity-60 transition-opacity')}>
      {/* Phone: cards */}
      <ul className="divide-y divide-slate-100 lg:hidden">
        {showSkeleton &&
          Array.from({ length: 4 }).map((_, i) => (
            <li key={i} className="space-y-2.5 px-4 py-4">
              <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
              <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
            </li>
          ))}
        {!showSkeleton &&
          rows.map((row, i) => (
            <li key={row[rowKey] ?? i} className="px-4 py-3.5">
              <div className="flex items-start gap-3">
                {indexCol && <span className="mt-0.5 shrink-0 text-xs font-medium tabular-nums text-slate-400">{startIndex + i + 1}.</span>}
                <div className="min-w-0 flex-1 break-words text-sm font-medium text-slate-800">{titleCol && cell(titleCol, row, i)}</div>
                {actionsCol && <div className="-my-1 -mr-2 shrink-0">{cell(actionsCol, row, i)}</div>}
              </div>
              {detailCols.length > 0 && (
                <dl className={cx('mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3 md:grid-cols-4', indexCol && 'pl-6')}>
                  {detailCols.map((c) => (
                    <div key={c.key} className="min-w-0">
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{c.header}</dt>
                      <dd className="mt-0.5 break-words text-sm text-slate-700">{cell(c, row, i)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
      </ul>

      {/* Tablet / desktop: table */}
      <div className="hidden overflow-x-auto lg:block">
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
                      {cell(c, row, i)}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!loading && rows.length === 0 && <EmptyState action={emptyAction} />}
    </div>
  );
}
