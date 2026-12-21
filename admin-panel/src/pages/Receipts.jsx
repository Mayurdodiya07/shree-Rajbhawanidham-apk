import { useTranslation } from 'react-i18next';
import { Download, FileText, Search } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fileUrl } from '../api/client';
import useList from '../hooks/useList';
import { Badge, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/ui/Pagination';
import ExportMenu from '../components/ui/ExportMenu';
import { Select } from '../components/form/FormFields';
import { fetchAll } from '../utils/exporter';
import { fmtDate, fmtMoney } from '../utils/format';
import { BatchSelect } from './Attendance';

const MODES = ['cash', 'upi', 'bank', 'cheque', 'online'];

/** Every recorded (= verified) fee payment with its receipt number and PDF */
export default function Receipts() {
  const { t } = useTranslation();
  const list = useList('/receipts', { limit: 20 });
  // opened from the header calendar ("1 fee payment(s)"): show that day's receipts
  const [params] = useSearchParams();
  const day = params.get('date');
  const { setFilter } = list;
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return;
    setFilter('from', day);
    setFilter('to', day);
  }, [day, setFilter]);
  const s = list.extra.summary || {};
  const exportData = async () => {
    const rows = await fetchAll('/receipts', { ...list.filters, q: list.q });
    return {
      headers: [t('mod.rcp.receiptNo'), t('mod.date'), t('mod.student'), t('mod.rollNo'), t('mod.batch'), t('mod.rcp.amount'), t('mod.rcp.mode'), t('mod.rcp.reference')],
      rows: rows.map((r) => [r.payment.receiptNo || '', fmtDate(r.payment.date), r.student?.name || '', r.student?.rollNo || '', r.batch?.name || '', r.payment.amount, t(`enums.payMode.${r.payment.mode}`, r.payment.mode), r.payment.reference || '']),
    };
  };
  return (
    <div className="fade-in space-y-5">
      <PageHeader title={t('nav.receipts')} subtitle={t('mod.rcp.sub')} actions={<ExportMenu title={t('nav.receipts')} filename="receipts" getData={exportData} />} />
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3"><p className="text-xs text-slate-500">{t('mod.rcp.count')}</p><p className="text-xl font-bold text-slate-900">{s.count ?? '…'}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3"><p className="text-xs text-slate-500">{t('mod.rcp.sum')}</p><p className="text-xl font-bold text-emerald-700">{fmtMoney(s.amount || 0)}</p></div>
      </div>
      <Card bodyClass="p-0">
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder={t('mod.search')} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
          </div>
          <div className="w-full sm:w-44"><BatchSelect includeAll value={list.filters.batch} onChange={(v) => list.setFilter('batch', v)} /></div>
          <div className="w-full sm:w-40"><Select value={list.filters.mode || ''} onChange={(v) => list.setFilter('mode', v)} placeholder={`${t('mod.rcp.mode')}: ${t('mod.all')}`} options={MODES.map((m) => ({ value: m, label: t(`enums.payMode.${m}`) }))} /></div>
          <input type="date" className="input w-auto" aria-label={t('mod.from')} value={list.filters.from || ''} onChange={(e) => list.setFilter('from', e.target.value)} />
          <input type="date" className="input w-auto" aria-label={t('mod.to')} value={list.filters.to || ''} onChange={(e) => list.setFilter('to', e.target.value)} />
        </div>
        {list.loading && !list.rows.length ? <div className="flex justify-center py-12"><Spinner className="h-7 w-7 text-brand-600" /></div> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>{[t('mod.rcp.receiptNo'), t('mod.date'), t('mod.student'), t('mod.batch'), t('mod.rcp.amount'), t('mod.rcp.mode'), t('mod.rcp.reference'), ''].map((h, i) => <th key={i} className="px-3 py-2">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.rows.map((r) => (
                  <tr key={r.payment._id} className="hover:bg-orange-50/40">
                    <td className="px-3 py-2 font-mono text-xs text-slate-800">{r.payment.receiptNo || '—'}</td>
                    <td className="px-3 py-2">{fmtDate(r.payment.date)}</td>
                    <td className="px-3 py-2">{r.student ? <Link to={`/students/${r.student._id}`} className="font-medium text-slate-900 hover:text-brand-700">{r.student.name}</Link> : '—'}<span className="block text-xs text-slate-500">{r.student?.rollNo}</span></td>
                    <td className="px-3 py-2 text-slate-600">{r.batch?.name || '—'}</td>
                    <td className="px-3 py-2 font-semibold text-slate-900">{fmtMoney(r.payment.amount)}</td>
                    <td className="px-3 py-2"><Badge tone={r.payment.mode === 'online' ? 'blue' : 'slate'}>{t(`enums.payMode.${r.payment.mode}`, r.payment.mode)}</Badge></td>
                    <td className="px-3 py-2 text-xs text-slate-500">{r.payment.reference || '—'}</td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <a className="icon-btn hover:text-brand-700" href={fileUrl(r.receiptUrl)} target="_blank" rel="noreferrer" title={t('mod.rcp.openPdf')}><FileText className="h-4 w-4" /></a>
                        <a className="icon-btn hover:text-brand-700" href={fileUrl(`${r.receiptUrl}&download=1`)} title={t('mod.rcp.download')}><Download className="h-4 w-4" /></a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      </Card>
    </div>
  );
}
