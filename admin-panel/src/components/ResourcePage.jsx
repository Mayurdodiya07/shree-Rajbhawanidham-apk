import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarRange, Check, ChevronDown, FileUp, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import useList from '../hooks/useList';
import { cx, fmtMoney, loc } from '../utils/format';
import { Card, PageHeader } from './ui';
import DataTable from './ui/DataTable';
import Pagination from './ui/Pagination';
import { ConfirmDialog } from './ui/Modal';
import ResourceForm from './form/ResourceForm';
import ImportModal from './form/ImportModal';
import ExportMenu from './ui/ExportMenu';
import { fetchAll, tableData } from '../utils/exporter';
import { Select, clearOptionCache, useRelationOptions } from './form/FormFields';

function FilterControl({ filter, value, onChange }) {
  const { t, i18n } = useTranslation();
  const rel = useRelationOptions(filter.relation?.endpoint, filter.relation?.params);
  let options = [];
  if (filter.relation) options = rel.rows.map((r) => ({ value: r._id, label: filter.relation.label(r, i18n.language) }));
  else if (filter.optionsGroup) options = filter.options.map((v) => ({ value: v, label: t(`enums.${filter.optionsGroup}.${v}`, v) }));
  else options = filter.options || [];
  return (
    <div className="min-w-0 sm:min-w-[150px] sm:flex-none">
      <Select value={value ?? ''} onChange={onChange} options={options} placeholder={`${t(filter.labelKey)}: ${t('common.all')}`} />
    </div>
  );
}

const TONES = {
  brand: 'border-l-brand-500', green: 'border-l-emerald-500', amber: 'border-l-orange-400', blue: 'border-l-sky-500', red: 'border-l-red-500', slate: 'border-l-slate-400',
};

function QuickRange({ value, onPick }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="btn btn-outline" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {value ? t(`dr.${value}`) : t('dr.quick')} <ChevronDown className="h-4 w-4 text-slate-400" />
      </button>
      {open && (
        <ul role="listbox" className="fade-in absolute left-0 z-30 mt-2 w-44 overflow-hidden rounded-xl border border-orange-100 bg-white py-1 shadow-lg">
          {['today', 'week', 'month'].map((k) => (
            <li key={k}>
              <button
                type="button"
                role="option"
                aria-selected={value === k}
                onClick={() => {
                  onPick(k);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-slate-700 hover:bg-orange-50"
              >
                {t(`dr.${k}`)}
                {value === k && <Check className="h-4 w-4 text-brand-600" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** From / To pickers (inclusive days) plus quick ranges. Values are YYYY-MM-DD strings sent as ?from= & ?to=. */
function DateRange({ from, to, onChange }) {
  const { t } = useTranslation();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const quick = (key) => {
    const now = new Date();
    if (key === 'today') return [iso(now), iso(now)];
    if (key === 'week') return [iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)), iso(now)];
    return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)];
  };
  const active = ['today', 'week', 'month'].find((k) => {
    const [a, b] = quick(k);
    return from === a && to === b;
  });
  return (
    <div className="col-span-2 flex flex-wrap items-center gap-2">
      <CalendarRange className="hidden h-4 w-4 text-brand-500 sm:block" />
      <input type="date" className="input min-w-0 flex-1 sm:w-auto sm:flex-none" value={from || ''} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} aria-label={t('dr.from')} title={t('dr.from')} />
      <span className="text-xs text-slate-400">{t('dr.to')}</span>
      <input type="date" className="input min-w-0 flex-1 sm:w-auto sm:flex-none" value={to || ''} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} aria-label={t('dr.to')} title={t('dr.to')} />
      <QuickRange value={active} onPick={(k) => onChange(...quick(k))} />
    </div>
  );
}

/**
 * Config-driven CRUD page with server pagination, search, filters, add/edit/delete.
 */
export default function ResourcePage({
  titleKey, subKey, endpoint, columns, fields, filters = [], canWrite = true, canDelete, rowName, rowActions, headerActions,
  importConfig, formSize = 'md', transform, initialFilters, sort, addLabelKey, canEditRow, afterContent, hideEdit, formTitle, topContent, summaryItems, dateFilter = true, exportable = true, exportName,
}) {
  const { t, i18n } = useTranslation();
  const { isAdmin } = useAuth();
  const list = useList(endpoint, { limit: 10, filters: initialFilters, sort });
  const [searchParams, setSearchParams] = useSearchParams();

  // Apply filters / search coming from a link such as /fees?status=pending (dashboard cards) or /students?q=Raj (global search)
  useEffect(() => {
    let applied = false;
    filters.forEach((fl) => {
      const v = searchParams.get(fl.name);
      if (v) {
        list.setFilter(fl.name, v);
        applied = true;
      }
    });
    const term = searchParams.get('q');
    if (term) {
      list.setQ(term);
      applied = true;
    }
    if (applied) setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const [formRow, setFormRow] = useState(undefined); // undefined=closed, null=create, object=edit
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [importing, setImporting] = useState(false);

  const mayDelete = canDelete ?? isAdmin;
  const ctx = { t, lang: i18n.language, reload: list.reload, openEdit: setFormRow };

  const cols = useMemo(() => {
    const base = columns(ctx).map((c) => ({ ...c, header: c.header ?? t(c.headerKey) }));
    base.unshift({
      key: '__n',
      header: '#',
      className: 'w-12 text-slate-400',
      render: (_, i) => i + 1,
    });
    const hasActions = canWrite || mayDelete || rowActions;
    if (hasActions) {
      base.push({
        key: '__actions',
        header: t('common.actions'),
        align: 'right',
        render: (row) => (
          <div className="flex items-center justify-end gap-0.5">
            {rowActions?.(row, ctx)}
            {canWrite && !hideEdit && (canEditRow ? canEditRow(row) : true) && (
              <button type="button" className="icon-btn hover:text-brand-700" onClick={() => setFormRow(row)} title={t('common.edit')} aria-label={t('common.edit')}>
                <Pencil className="h-4 w-4" />
              </button>
            )}
            {mayDelete && (
              <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" onClick={() => setToDelete(row)} title={t('common.delete')} aria-label={t('common.delete')}>
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ),
      });
    }
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, i18n.language, canWrite, mayDelete, list.rows]);

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await api.delete(`${endpoint}/${toDelete._id}`);
      toast.success(t('common.deleted'));
      clearOptionCache();
      setToDelete(null);
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setDeleting(false);
    }
  };

  // print / Excel of everything the current search + filters match (all pages, not just the visible one)
  const getExport = async () => {
    const params = {};
    if (list.q) params.q = list.q;
    Object.entries(list.filters).forEach(([k, v]) => {
      if (v !== '' && v !== undefined && v !== null) params[k] = v;
    });
    if (sort) params.sort = sort;
    const rows = await fetchAll(endpoint, params);
    return tableData(columns(ctx).map((c) => ({ ...c, header: c.header ?? t(c.headerKey) })), rows);
  };

  const hasActiveFilters = list.q || Object.values(list.filters).some((v) => v);
  const nameOf = (row) => (rowName ? rowName(row, i18n.language) : row.name || loc(row.title, i18n.language) || row._id);

  return (
    <div className="fade-in">
      <PageHeader
        title={t(titleKey)}
        subtitle={subKey ? t(subKey) : undefined}
        actions={
          <>
            {headerActions?.(ctx)}
            {exportable && <ExportMenu title={t(titleKey)} filename={exportName || endpoint.replace(/^\/+/, '').replace(/\W+/g, '-')} getData={getExport} disabled={list.loading || list.meta.total === 0} />}
            {importConfig && canWrite && (
              <button type="button" className="btn btn-outline" onClick={() => setImporting(true)}>
                <FileUp className="h-4 w-4" /> <span className="hidden sm:inline">{t('common.import')}</span>
              </button>
            )}
            {canWrite && (
              <button type="button" className="btn btn-primary" onClick={() => setFormRow(null)}>
                <Plus className="h-4 w-4" /> {addLabelKey ? t(addLabelKey) : t('common.add')}
              </button>
            )}
          </>
        }
      />

      {topContent}

      {summaryItems && list.extra.summary && (
        <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {summaryItems.map((it) => (
            <div key={it.key} className={cx('card border-l-4 p-3', TONES[it.tone || 'brand'])}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">{t(it.labelKey)}</p>
              <p className="mt-0.5 truncate text-lg font-bold text-slate-900 sm:text-xl">{it.money ? fmtMoney(list.extra.summary[it.key]) : list.extra.summary[it.key]}</p>
              {it.hintKey && <p className="text-xs text-slate-400">{t(it.hintKey)}</p>}
            </div>
          ))}
        </div>
      )}

      <Card bodyClass="p-0">
        <div className="grid grid-cols-2 gap-2 border-b border-slate-100 p-3 sm:flex sm:flex-wrap sm:items-center">
          <div className="relative col-span-2 sm:min-w-[220px] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder={`${t('common.search')}…`} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
          </div>
          {filters.map((f) => (
            <FilterControl key={f.name} filter={f} value={list.filters[f.name]} onChange={(v) => list.setFilter(f.name, v)} />
          ))}
          {dateFilter && (
            <DateRange from={list.filters.from} to={list.filters.to} onChange={(a, b) => { list.setFilter('from', a); list.setFilter('to', b); }} />
          )}
          {/* Always rendered (just hidden) so applying a filter never reflows the toolbar */}
          <button
            type="button"
            className={cx('btn btn-ghost col-span-2', !hasActiveFilters && 'max-sm:hidden sm:invisible')}
            onClick={list.clearFilters}
            disabled={!hasActiveFilters}
            tabIndex={hasActiveFilters ? 0 : -1}
            aria-hidden={!hasActiveFilters}
          >
            <X className="h-4 w-4" /> {t('common.clear')}
          </button>
        </div>

        <DataTable
          columns={cols}
          rows={list.rows}
          loading={list.loading}
          startIndex={(list.meta.page - 1) * list.meta.limit}
          emptyAction={
            canWrite && !hasActiveFilters ? (
              <button type="button" className="btn btn-primary" onClick={() => setFormRow(null)}>
                <Plus className="h-4 w-4" /> {addLabelKey ? t(addLabelKey) : t('common.add')}
              </button>
            ) : undefined
          }
        />
        <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      </Card>

      {afterContent?.(ctx, list)}

      <ResourceForm
        open={formRow !== undefined}
        onClose={() => setFormRow(undefined)}
        endpoint={endpoint}
        fields={fields}
        row={formRow}
        size={formSize}
        transform={transform}
        title={formTitle ? formTitle(formRow, t) : `${formRow ? t('common.edit') : addLabelKey ? t(addLabelKey) : t('common.add')} · ${t(titleKey)}`}
        onSaved={list.reload}
      />

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        message={t('common.confirmDeleteMsg', { name: toDelete ? nameOf(toDelete) : '' })}
      />

      {importConfig && <ImportModal key={importing ? 'open' : 'closed'} open={importing} onClose={() => setImporting(false)} config={importConfig} onDone={list.reload} />}
    </div>
  );
}
