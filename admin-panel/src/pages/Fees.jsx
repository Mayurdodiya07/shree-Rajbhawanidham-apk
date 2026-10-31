import { useEffect, useRef, useState } from 'react';
import { IndianRupee, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import ResourcePage from '../components/ResourcePage';
import Modal from '../components/ui/Modal';
import { Avatar, EnumBadge, Spinner, StatCard } from '../components/ui';
import { Select } from '../components/form/FormFields';
import { cx, fmtDate, fmtMoney, toDateInput } from '../utils/format';

const batchRel = { endpoint: '/batches', label: (r) => r.name };
const studentRel = { endpoint: '/students', label: (r) => `${r.name}${r.rollNo ? ` · ${r.rollNo}` : ''}` };

const feeFields = [
  { name: 'student', labelKey: 'f.student', type: 'relation', relation: studentRel, required: true, disabledOnEdit: true, span: 2 },
  { name: 'batch', labelKey: 'f.batch', type: 'relation', relation: batchRel },
  { name: 'dueDate', labelKey: 'f.dueDate', type: 'date' },
  { name: 'totalAmount', labelKey: 'f.totalAmount', type: 'number', required: true, min: 0 },
  { name: 'discount', labelKey: 'f.discount', type: 'number', default: 0, min: 0 },
];

const MODES = ['cash', 'upi', 'bank', 'cheque', 'online'];

function PaymentModal({ fee, onClose, onChanged }) {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [form, setForm] = useState({ amount: '', date: toDateInput(new Date()), mode: 'cash', reference: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);

  useEffect(() => {
    if (fee) setForm((f) => ({ ...f, amount: fee.dueAmount || '', reference: '', note: '' }));
  }, [fee?._id, fee?.dueAmount]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!fee) return null;
  const pct = fee.netAmount ? Math.min(100, Math.round((fee.paidAmount / fee.netAmount) * 100)) : 0;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target ? e.target.value : e }));

  const add = async (e) => {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!amount || amount < 1) return toast.error(t('common.required', { field: t('f.amount') }));
    if (amount > fee.dueAmount) return toast.error(t('fee.exceed'));
    setBusy(true);
    try {
      const res = await api.post(`/fees/${fee._id}/payments`, { ...form, amount });
      toast.success(t('fee.recorded'));
      onChanged(res.data.data);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p) => {
    setRemoving(p._id);
    try {
      const res = await api.delete(`/fees/${fee._id}/payments/${p._id}`);
      toast.success(t('fee.removed'));
      onChanged(res.data.data);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Modal open onClose={onClose} size="lg" title={t('fee.record')} subtitle={`${fee.student?.name} · ${fee.student?.rollNo || ''}`}>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          [t('fee.total'), fmtMoney(fee.netAmount), 'text-slate-900'],
          [t('fee.collected'), fmtMoney(fee.paidAmount), 'text-emerald-600'],
          [t('fee.due'), fmtMoney(fee.dueAmount), fee.dueAmount ? 'text-amber-600' : 'text-emerald-600'],
        ].map(([label, val, cls]) => (
          <div key={label} className="rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
            <p className={cx('mt-0.5 text-xl font-bold', cls)}>{val}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
      </div>

      {fee.dueAmount > 0 && (
        <form onSubmit={add} className="mt-5 rounded-xl border border-slate-200 p-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="label">{t('f.amount')}</label>
              <input className="input" type="number" min="1" max={fee.dueAmount} value={form.amount} onChange={set('amount')} />
            </div>
            <div>
              <label className="label">{t('f.date')}</label>
              <input className="input" type="date" value={form.date} onChange={set('date')} />
            </div>
            <div>
              <label className="label">{t('f.mode')}</label>
              <Select value={form.mode} onChange={set('mode')} placeholder={null} options={MODES.map((m) => ({ value: m, label: t(`enums.payMode.${m}`) }))} />
            </div>
            <div>
              <label className="label">{t('f.reference')}</label>
              <input className="input" value={form.reference} onChange={set('reference')} />
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? <Spinner className="h-4 w-4" /> : <IndianRupee className="h-4 w-4" />} {t('fee.record')}
            </button>
          </div>
        </form>
      )}

      <h4 className="mb-2 mt-5 text-sm font-semibold text-slate-800">{t('fee.history')}</h4>
      {fee.payments.length === 0 ? (
        <p className="rounded-lg bg-slate-50 py-6 text-center text-sm text-slate-500">{t('fee.noPayments')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">{t('f.date')}</th>
                <th className="px-3 py-2">{t('f.amount')}</th>
                <th className="px-3 py-2">{t('f.mode')}</th>
                <th className="px-3 py-2">{t('f.reference')}</th>
                {isAdmin && <th className="w-10" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {fee.payments.map((p) => (
                <tr key={p._id}>
                  <td className="px-3 py-2">{fmtDate(p.date)}</td>
                  <td className="px-3 py-2 font-semibold text-slate-900">{fmtMoney(p.amount)}</td>
                  <td className="px-3 py-2">{t(`enums.payMode.${p.mode}`)}</td>
                  <td className="px-3 py-2 text-slate-500">{p.reference || '—'}</td>
                  {isAdmin && (
                    <td className="px-2">
                      <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" onClick={() => remove(p)} disabled={removing === p._id} aria-label={t('fee.removePayment')}>
                        {removing === p._id ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export default function FeesPage() {
  const { t } = useTranslation();
  const [payRow, setPayRow] = useState(null);
  const [totals, setTotals] = useState(null);
  const reloadRef = useRef(null);

  const loadTotals = () => api.get('/dashboard').then((r) => setTotals(r.data.data.fees)).catch(() => {});
  useEffect(() => {
    loadTotals();
  }, []);

  return (
    <>
      <ResourcePage
        titleKey="nav.fees" subKey="sub.fees" endpoint="/fees" fields={feeFields} addLabelKey="fee.add"
        rowName={(r) => r.student?.name}
        summaryItems={[
          { key: 'records', labelKey: 'dr.records', tone: 'brand' },
          { key: 'total', labelKey: 'fee.total', money: true, tone: 'blue' },
          { key: 'collectedInRange', labelKey: 'dr.collectedInRange', hintKey: 'dr.collectedHint', money: true, tone: 'green' },
          { key: 'due', labelKey: 'fee.due', money: true, tone: 'amber' },
        ]}
        topContent={
          totals && (
            <div className="mb-5 grid gap-4 sm:grid-cols-3">
              <StatCard icon={IndianRupee} tone="brand" label={t('fee.total')} value={fmtMoney(totals.total)} />
              <StatCard icon={IndianRupee} tone="green" label={t('fee.collected')} value={fmtMoney(totals.collected)} />
              <StatCard icon={IndianRupee} tone="amber" label={t('fee.pending')} value={fmtMoney(totals.pending)} />
            </div>
          )
        }
        filters={[
          { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['pending', 'partial', 'paid'] },
          { name: 'batch', labelKey: 'f.batch', relation: batchRel },
        ]}
        columns={() => [
          {
            key: 'student', headerKey: 'f.student',
            render: (r) => (
              <div className="flex items-center gap-3">
                <Avatar name={r.student?.name} />
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{r.student?.name}</p>
                  <p className="text-xs text-slate-500">{r.student?.rollNo}</p>
                </div>
              </div>
            ),
          },
          { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || '—' },
          { key: 'net', headerKey: 'f.netAmount', render: (r) => fmtMoney(r.netAmount) },
          {
            key: 'paid', headerKey: 'f.paid',
            render: (r) => {
              const pct = r.netAmount ? Math.min(100, Math.round((r.paidAmount / r.netAmount) * 100)) : 0;
              return (
                <div className="w-36">
                  <p className="text-sm font-medium text-slate-800">{fmtMoney(r.paidAmount)}</p>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            },
          },
          { key: 'due', headerKey: 'f.due', render: (r) => <span className={r.dueAmount ? 'font-semibold text-amber-600' : 'text-slate-400'}>{fmtMoney(r.dueAmount)}</span> },
          { key: 'dueDate', headerKey: 'f.dueDate', render: (r) => fmtDate(r.dueDate) },
          { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
        ]}
        rowActions={(row, ctx) => {
          reloadRef.current = ctx.reload;
          return (
            <button type="button" className="icon-btn hover:text-emerald-600" onClick={() => setPayRow(row)} title={t('fee.record')} aria-label={t('fee.record')}>
              <IndianRupee className="h-4 w-4" />
            </button>
          );
        }}
      />
      <PaymentModal
        fee={payRow}
        onClose={() => setPayRow(null)}
        onChanged={(updated) => {
          setPayRow(updated);
          reloadRef.current?.();
          loadTotals();
        }}
      />
    </>
  );
}
