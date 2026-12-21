import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, Check, CircleAlert, CircleHelp, Eye, ExternalLink, FileText, Loader2, Upload, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg, fileUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import CredentialsModal from '../components/CredentialsModal';
import ResourcePage from '../components/ResourcePage';
import Modal from '../components/ui/Modal';
import { Avatar, EnumBadge, Spinner } from '../components/ui';
import { cx, fmtDate, fmtDateTime, fmtMoney } from '../utils/format';

const APPS = ['gpay', 'phonepe', 'paytm', 'bhim', 'bank', 'other'];
const studentRel = { endpoint: '/students', label: (r) => `${r.name}${r.rollNo ? ` · ${r.rollNo}` : ''}` };

const accountFields = [
  { name: 'label', labelKey: 'pay.label', type: 'text', required: true, placeholder: 'Google Pay – Rajbhavani Dham' },
  { name: 'app', labelKey: 'pay.app', type: 'select', optionsGroup: 'payApp', options: APPS, default: 'gpay' },
  { name: 'holderName', labelKey: 'pay.holder', type: 'text' },
  { name: 'upiId', labelKey: 'pay.upiId', type: 'text', placeholder: 'name@upi' },
  { name: 'qrImage', labelKey: 'pay.qr', type: 'file', image: true, accept: 'image/*', span: 2 },
  { name: 'bankDetails', labelKey: 'pay.bank', type: 'textarea', span: 2 },
  { name: 'instructions', labelKey: 'pay.instructions', type: 'textarea', span: 2 },
  { name: 'order', labelKey: 'f.order', type: 'number', default: 0 },
  { name: 'isActive', labelKey: 'f.active', type: 'checkbox', default: true },
];

const Field = ({ label, children }) => (
  <div>
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    <div className="mt-0.5 text-sm font-medium text-slate-900">{children || '—'}</div>
  </div>
);

function ProofModal({ row, onClose, onDone }) {
  const { t } = useTranslation();
  const [remark, setRemark] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState('');

  if (!row) return null;
  const st = row.student || {};
  const pending = row.status === 'pending';

  const review = async (action) => {
    setBusy(action);
    try {
      const res = await api.post(`/payment-requests/${row._id}/review`, { action, remark, amount: amount || undefined });
      toast.success(t(action === 'approve' ? 'pay.approvedMsg' : 'pay.rejectedMsg'));
      setRemark('');
      setAmount('');
      onDone(res.data.data);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal open onClose={onClose} size="lg" title={t('pay.proofTitle')} subtitle={`${st.name || ''}${st.rollNo ? ` · ${st.rollNo}` : ''}`}>
      <div className="grid gap-5 md:grid-cols-[260px_1fr]">
        <div>
          {row.screenshot ? (
            <a href={fileUrl(row.screenshot)} target="_blank" rel="noreferrer" className="group relative block overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <img src={fileUrl(row.screenshot)} alt={t('pay.screenshot')} className="max-h-96 w-full object-contain" />
              <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-slate-900/70 px-2 py-1 text-xs text-white opacity-0 transition group-hover:opacity-100">
                <ExternalLink className="h-3 w-3" /> {t('pay.openFull')}
              </span>
            </a>
          ) : (
            <p className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">{t('pay.noShot')}</p>
          )}
        </div>

        <div>
          <div className="mb-4 flex items-center gap-3">
            <Avatar name={st.name} size="h-11 w-11" />
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-900">{st.name}</p>
              <p className="text-xs text-slate-500">{[st.phone, st.email].filter(Boolean).join(' · ')}</p>
            </div>
            <span className="ml-auto"><EnumBadge value={row.status} /></span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Field label={t('f.amount')}><span className="text-lg font-bold text-emerald-600">{fmtMoney(row.amount)}</span></Field>
            <Field label={t('pay.paidOn')}>{fmtDate(row.paidOn)}</Field>
            <Field label={t('f.reference')}>{row.reference}</Field>
            <Field label={t('f.batch')}>{st.batch?.name}</Field>
            <Field label={t('pay.paidTo')}>{row.account ? `${row.account.label}${row.account.upiId ? ` (${row.account.upiId})` : ''}` : ''}</Field>
            <Field label={t('pay.submittedAt')}>{fmtDateTime(row.createdAt)}</Field>
            <div className="col-span-2"><Field label={t('f.note')}>{row.note}</Field></div>
            {!pending && (
              <>
                <Field label={t('pay.reviewedBy')}>{row.reviewedBy?.name}</Field>
                <Field label={t('pay.reviewedAt')}>{fmtDateTime(row.reviewedAt)}</Field>
                <div className="col-span-2"><Field label={t('pay.remark')}>{row.remark}</Field></div>
              </>
            )}
          </div>

          {pending && (
            <div className="mt-5 rounded-xl border border-slate-200 p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label">{t('pay.approveAmount')}</label>
                  <input className="input" type="number" min="1" placeholder={String(row.amount)} value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">{t('pay.remark')}</label>
                  <input className="input" value={remark} onChange={(e) => setRemark(e.target.value)} placeholder={t('pay.remarkHint')} />
                </div>
              </div>
              <p className="mt-2 text-xs text-slate-500">{t('pay.approveHint')}</p>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" className="btn btn-secondary text-red-600" disabled={!!busy} onClick={() => review('reject')}>
                  {busy === 'reject' ? <Spinner className="h-4 w-4" /> : <X className="h-4 w-4" />} {t('pay.reject')}
                </button>
                <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => review('approve')}>
                  {busy === 'approve' ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />} {t('pay.approve')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function RequestsTab() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(null);
  const reloadRef = useRef(null);

  return (
    <>
      <ResourcePage
        titleKey="nav.payments" subKey="sub.payments" endpoint="/payment-requests" fields={[]} canWrite={false} hideEdit
        rowName={(r) => r.student?.name}
        summaryItems={[
          { key: 'pending', labelKey: 'pay.pending', tone: 'amber' },
          { key: 'approved', labelKey: 'pay.approvedCount', tone: 'green' },
          { key: 'rejected', labelKey: 'pay.rejectedCount', tone: 'brand' },
          { key: 'approvedAmount', labelKey: 'pay.approvedAmount', money: true, tone: 'blue' },
        ]}
        filters={[
          { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['pending', 'approved', 'rejected'] },
          { name: 'student', labelKey: 'f.student', relation: studentRel },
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
          {
            key: 'shot', headerKey: 'pay.screenshot',
            render: (r) => (r.screenshot ? <img src={fileUrl(r.screenshot)} alt="" className="h-12 w-9 rounded-md border border-slate-200 object-cover" /> : '—'),
          },
          { key: 'amount', headerKey: 'f.amount', render: (r) => <span className="font-semibold text-slate-900">{fmtMoney(r.amount)}</span> },
          { key: 'paidOn', headerKey: 'pay.paidOn', render: (r) => fmtDate(r.paidOn) },
          { key: 'ref', headerKey: 'f.reference', render: (r) => r.reference || '—' },
          { key: 'at', headerKey: 'pay.submittedAt', render: (r) => fmtDateTime(r.createdAt) },
          { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
        ]}
        rowActions={(row, ctx) => {
          reloadRef.current = ctx.reload;
          return (
            <button type="button" className="icon-btn hover:text-brand-600" onClick={() => setOpen(row)} title={t('common.details')} aria-label={t('common.details')}>
              <Eye className="h-4 w-4" />
            </button>
          );
        }}
      />
      <ProofModal
        row={open}
        onClose={() => setOpen(null)}
        onDone={(updated) => {
          setOpen(updated);
          reloadRef.current?.();
        }}
      />
    </>
  );
}

const METHODS = ['upi', 'card', 'netbanking', 'wallet', 'emi'];

function OnlineTab() {
  const { t } = useTranslation();
  const how = (r) => {
    if (r.method === 'card') return `${r.emi ? 'EMI · ' : ''}${[r.cardNetwork, r.cardType].filter(Boolean).join(' ')}${r.cardLast4 ? ` ****${r.cardLast4}` : ''}`;
    if (r.method === 'upi') return r.vpa || 'UPI';
    if (r.method === 'netbanking') return r.bank || 'Netbanking';
    if (r.method === 'wallet') return r.wallet || 'Wallet';
    return r.method || '—';
  };
  return (
    <ResourcePage
      titleKey="pay.tabOnline" subKey="pay.onlineSub" endpoint="/gateway-payments" fields={[]} canWrite={false} hideEdit
      rowName={(r) => r.student?.name}
      summaryItems={[
        { key: 'collected', labelKey: 'pay.collected', money: true, tone: 'green' },
        { key: 'count', labelKey: 'pay.txns', tone: 'blue' },
        { key: 'gatewayFee', labelKey: 'pay.gwFee', money: true, tone: 'amber' },
        { key: 'net', labelKey: 'pay.netAmt', money: true, tone: 'brand' },
        { key: 'failed', labelKey: 'pay.failedN', tone: 'red' },
      ]}
      filters={[
        { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['paid', 'failed', 'created', 'refunded'] },
        { name: 'method', labelKey: 'pay.howPaid', optionsGroup: 'payMethod', options: METHODS },
        { name: 'student', labelKey: 'f.student', relation: studentRel },
      ]}
      afterContent={(ctx, list) => {
        const rows = list.extra?.summary?.byMethod || [];
        if (!rows.length) return null;
        return (
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="mb-3 text-sm font-semibold text-slate-800">{t('pay.byMethod')}</p>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {rows.map((m) => (
                <div key={m.method} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t(`enums.payMethod.${m.method}`, m.method)}</p>
                  <p className="mt-0.5 text-lg font-bold text-slate-900">{fmtMoney(m.amount)}</p>
                  <p className="text-xs text-slate-500">{m.count} {t('pay.txns')}</p>
                </div>
              ))}
            </div>
          </div>
        );
      }}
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
        { key: 'amount', headerKey: 'f.amount', render: (r) => <span className="font-semibold text-slate-900">{fmtMoney(r.amount)}</span> },
        { key: 'method', headerKey: 'pay.howPaid', render: (r) => (r.method ? <div><p className="font-medium text-slate-800">{t(`enums.payMethod.${r.emi ? 'emi' : r.method}`, r.method)}</p><p className="text-xs text-slate-500">{how(r)}</p></div> : '—') },
        { key: 'fee', headerKey: 'pay.gwFee', render: (r) => (r.status === 'paid' ? fmtMoney(r.gatewayFee) : '—') },
        { key: 'pid', headerKey: 'pay.payId', render: (r) => <span className="font-mono text-xs text-slate-600">{r.paymentId || '—'}</span> },
        { key: 'at', headerKey: 'pay.submittedAt', render: (r) => fmtDateTime(r.paidAt || r.createdAt) },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
      ]}
    />
  );
}

function AccountsTab() {
  return (
    <ResourcePage
      titleKey="pay.accountsTitle" subKey="pay.accountsSub" endpoint="/payment-accounts" sort="order" fields={accountFields} formSize="lg" addLabelKey="pay.addAccount"
      rowName={(r) => r.label} dateFilter={false}
      columns={({ t }) => [
        {
          key: 'qr', headerKey: 'pay.qr',
          render: (r) => (r.qrImage ? (
            <a href={fileUrl(r.qrImage)} target="_blank" rel="noreferrer"><img src={fileUrl(r.qrImage)} alt="QR" className="h-14 w-14 rounded-lg border border-slate-200 object-cover" /></a>
          ) : <span className="inline-block h-14 w-14 rounded-lg bg-slate-100" />),
        },
        {
          key: 'label', headerKey: 'pay.label',
          render: (r) => (
            <div className="min-w-0">
              <p className="truncate font-medium text-slate-900">{r.label}</p>
              <p className="text-xs text-slate-500">{r.holderName}</p>
            </div>
          ),
        },
        { key: 'app', headerKey: 'pay.app', render: (r) => t(`enums.payApp.${r.app}`, r.app) },
        { key: 'upi', headerKey: 'pay.upiId', render: (r) => r.upiId || '—' },
        { key: 'active', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isActive ? 'active' : 'inactive'} /> },
      ]}
    />
  );
}

function ShotPreview({ src, label }) {
  if (!src) return null;
  return (
    <a href={fileUrl(src)} target="_blank" rel="noreferrer" className="block">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      {/\.pdf$/i.test(src) ? (
        <span className="flex h-40 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-sm text-brand-700">PDF ↗</span>
      ) : (
        <img src={fileUrl(src)} alt={label} className="max-h-72 w-full rounded-xl border border-slate-200 bg-slate-50 object-contain" />
      )}
    </a>
  );
}

/** AI reading of the leaving / caste / birth certificate: a helper for the office, never a decision */
const AI_TONE = {
  verified: { cls: 'border-emerald-300 bg-emerald-50 text-emerald-700', Icon: BadgeCheck },
  partial: { cls: 'border-amber-300 bg-amber-50 text-amber-700', Icon: CircleAlert },
  mismatch: { cls: 'border-red-300 bg-red-50 text-red-700', Icon: CircleAlert },
  unreadable: { cls: 'border-red-300 bg-red-50 text-red-700', Icon: CircleAlert },
  pending: { cls: 'border-slate-200 bg-slate-50 text-slate-500', Icon: Loader2 },
};
const aiTone = (status) => AI_TONE[status] || { cls: 'border-slate-200 bg-slate-50 text-slate-500', Icon: CircleHelp };

export function AiCheckBadge({ check, compact = false }) {
  const { t } = useTranslation();
  if (!check?.status) return compact ? <span className="text-slate-400">—</span> : null;
  const { cls, Icon } = aiTone(check.status);
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold', cls)} title={check.reason || ''}>
      <Icon className={cx('h-3.5 w-3.5', check.status === 'pending' && 'animate-spin')} /> {t(`adm.ai.${check.status}`)}
    </span>
  );
}

function AiCheckPanel({ check }) {
  const { t } = useTranslation();
  if (!check?.status) return null;
  const { cls } = aiTone(check.status);
  return (
    <div className={cx('mt-4 rounded-xl border p-3 text-sm', cls)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{t('adm.ai.title')}</p>
        <AiCheckBadge check={check} />
      </div>
      {check.status !== 'pending' && (
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-slate-700 sm:grid-cols-2">
          <div><dt className="text-xs text-slate-500">{t('adm.ai.chosen')}</dt><dd>{check.caste || '—'}</dd></div>
          <div><dt className="text-xs text-slate-500">{t('adm.ai.found')}</dt><dd className="font-medium">{check.casteFound || '—'}</dd></div>
          {check.matchedSamaj && <div><dt className="text-xs text-slate-500">{t('adm.ai.samaj')}</dt><dd>{check.matchedSamaj}</dd></div>}
          {check.nameFound && (
            <div>
              <dt className="text-xs text-slate-500">{t('adm.ai.name')}</dt>
              <dd>{check.nameFound} {check.nameMatches === false && <span className="font-semibold text-red-600">· {t('adm.ai.nameDiffers')}</span>}</dd>
            </div>
          )}
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">{t('adm.ai.document')}</dt>
            <dd>
              {check.docUrl ? <a className="text-brand-700 hover:underline" href={fileUrl(check.docUrl)} target="_blank" rel="noreferrer">{check.docTitle}</a> : check.docTitle || '—'}
              {check.checkedAt ? ` · ${fmtDateTime(check.checkedAt)}` : ''}
              {check.confidence != null ? ` · ${Math.round(check.confidence * 100)}%` : ''}
            </dd>
          </div>
          {check.reason && <div className="sm:col-span-2 text-xs text-slate-500">{check.reason}</div>}
        </dl>
      )}
      <p className="mt-2 text-xs text-slate-500">{t('adm.ai.note')}</p>
    </div>
  );
}

function AdmissionModal({ row, onClose, onDone, onCreated }) {
  const { t } = useTranslation();
  const [remark, setRemark] = useState('');
  const [amount, setAmount] = useState('');
  const [years, setYears] = useState(3);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  if (!row) return null;
  const pending = row.status === 'pending';
  const pay = row.payment || {};

  const review = async (action) => {
    setBusy(action);
    try {
      const res = await api.post(`/admissions/${row._id}/review`, { action, remark, amount: amount || undefined, years, password: password || undefined });
      toast.success(res.data.message);
      onDone(res.data.data);
      if (res.data.credentials) onCreated({ ...res.data.credentials, name: row.fullName });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal open onClose={onClose} size="xl" title={`${t('adm.title')} · ${row.formNo || ''}`} subtitle={row.fullName}>
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div>
          <div className="mb-4 flex items-center gap-3">
            {row.photo ? <img src={fileUrl(row.photo)} alt="" className="h-24 w-20 rounded-lg border border-slate-200 object-cover" /> : <Avatar name={row.fullName} size="h-16 w-16" />}
            <div className="min-w-0">
              <p className="text-lg font-semibold text-slate-900">{row.fullName}</p>
              <p className="text-sm text-slate-500">{row.batch?.name}</p>
              <span className="mt-1 inline-block"><EnumBadge value={row.status} /></span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <Field label={t('adm.birthDate')}>{row.birthDate ? fmtDate(row.birthDate) : ''}</Field>
            <Field label={t('adm.caste')}>{row.caste}</Field>
            <Field label={t('adm.education')}>{row.education}</Field>
            <Field label={t('adm.whatsapp')}>{row.whatsapp}</Field>
            <Field label={t('f.email')}>{row.email}</Field>
            <Field label={t('adm.parentJob')}>{row.parentJob}</Field>
            <Field label={t('adm.parentPhone1')}>{row.parentPhone1}</Field>
            <Field label={t('adm.parentPhone2')}>{row.parentPhone2}</Field>
            <div className="sm:col-span-2"><Field label={t('adm.currentAddress')}>{row.currentAddress}</Field></div>
            <div className="sm:col-span-2"><Field label={t('adm.nativePlace')}>{row.nativePlace}</Field></div>
            <Field label={t('adm.rules')}>{row.rulesAccepted ? `${t('common.yes')} · ${fmtDateTime(row.rulesAcceptedAt)}` : t('common.no')}</Field>
            <Field label={t('pay.submittedAt')}>{fmtDateTime(row.createdAt)}</Field>
          </div>

          <AiCheckPanel check={row.aiCheck} />

          <h4 className="mb-2 mt-5 text-sm font-semibold text-slate-800">{t('adm.documents')}</h4>
          {(row.documents || []).length === 0 ? (
            <p className="text-sm text-slate-500">—</p>
          ) : (
            <ul className="space-y-1.5">
              {row.documents.map((d) => (
                <li key={d.url}>
                  <a className="inline-flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm text-brand-700 hover:underline" href={fileUrl(d.url)} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" /> {d.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-4">
          <div className="rounded-xl bg-slate-50 p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('adm.payment')}</p>
            <p className="mt-1 text-xl font-bold text-emerald-600">{fmtMoney(pay.amount)}</p>
            <p className="text-slate-600">{fmtDate(pay.paidOn)} · {pay.reference || '—'}</p>
            {pay.account && <p className="text-xs text-slate-500">{pay.account.label}{pay.account.upiId ? ` (${pay.account.upiId})` : ''}</p>}
          </div>
          <ShotPreview src={pay.screenshot} label={t('pay.screenshot')} />
        </div>
      </div>

      {pending ? (
        <div className="mt-5 rounded-xl border border-slate-200 p-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="label">{t('pay.approveAmount')}</label>
              <input className="input" type="number" min="1" placeholder={String(pay.amount || '')} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <label className="label">{t('adm.years')}</label>
              <input className="input" type="number" min="1" max="10" value={years} onChange={(e) => setYears(e.target.value)} />
            </div>
            <div>
              <label className="label">{t('f.password')}</label>
              <input className="input" name="student-initial-password" autoComplete="new-password" data-lpignore="true" data-1p-ignore="true" placeholder={t('adm.autoPwd')} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div>
              <label className="label">{t('pay.remark')}</label>
              <input className="input" value={remark} onChange={(e) => setRemark(e.target.value)} />
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">{t('adm.approveHint')}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="btn btn-secondary text-red-600" disabled={!!busy} onClick={() => review('reject')}>
              {busy === 'reject' ? <Spinner className="h-4 w-4" /> : <X className="h-4 w-4" />} {t('pay.reject')}
            </button>
            <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => review('approve')}>
              {busy === 'approve' ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />} {t('adm.approve')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
          <Field label={t('pay.reviewedBy')}>{row.reviewedBy?.name}</Field>
          <Field label={t('pay.reviewedAt')}>{fmtDateTime(row.reviewedAt)}</Field>
          <Field label={t('f.rollNo')}>{row.student?.rollNo}</Field>
          <div className="sm:col-span-3"><Field label={t('pay.remark')}>{row.remark}</Field></div>
        </div>
      )}
    </Modal>
  );
}

function RulesModal({ open, onClose }) {
  const { t } = useTranslation();
  const [form, setForm] = useState({ rulesText: '', rulesFile: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) api.get('/settings/admission').then((r) => setForm((f) => ({ ...f, ...r.data.data }))).catch(() => {});
  }, [open]);

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    setBusy(true);
    try {
      const res = await api.post('/uploads', body, { timeout: 0 });
      setForm((f) => ({ ...f, rulesFile: res.data.data.url }));
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/settings/admission', form);
      toast.success(t('adm.saved'));
      onClose();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open} onClose={onClose} size="lg" title={t('adm.rulesTitle')} subtitle={t('adm.rulesSub')}
      footer={(
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4" />} {t('common.save')}</button>
        </>
      )}
    >
      <label className="label">{t('adm.rulesFile')}</label>
      <div className="mb-4 flex items-center gap-2">
        <input className="input" value={form.rulesFile} onChange={(e) => setForm((f) => ({ ...f, rulesFile: e.target.value }))} placeholder="https://…" />
        <label className={cx('btn btn-outline shrink-0 cursor-pointer', busy && 'pointer-events-none opacity-60')}>
          {busy ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />} {t('common.upload')}
          <input type="file" className="hidden" accept=".pdf,image/*" onChange={upload} />
        </label>
      </div>
      <label className="label">{t('adm.rulesText')}</label>
      <textarea className="input" rows={12} value={form.rulesText} onChange={(e) => setForm((f) => ({ ...f, rulesText: e.target.value }))} />
      <label className="label mt-4">{t('adm.note')}</label>
      <textarea className="input" rows={3} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
    </Modal>
  );
}

function AdmissionsTab() {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [open, setOpen] = useState(null);
  const [creds, setCreds] = useState(null);
  const [rules, setRules] = useState(false);
  const reloadRef = useRef(null);

  return (
    <>
      <ResourcePage
        titleKey="adm.title" subKey="adm.sub" endpoint="/admissions" fields={[]} canWrite={false} hideEdit
        rowName={(r) => r.fullName}
        headerActions={() => isAdmin && (
          <button type="button" className="btn btn-outline" onClick={() => setRules(true)}><FileText className="h-4 w-4" /> {t('adm.rulesBtn')}</button>
        )}
        summaryItems={[
          { key: 'pending', labelKey: 'pay.pending', tone: 'amber' },
          { key: 'approved', labelKey: 'pay.approvedCount', tone: 'green' },
          { key: 'rejected', labelKey: 'pay.rejectedCount', tone: 'brand' },
          { key: 'total', labelKey: 'common.total', tone: 'blue' },
        ]}
        filters={[
          { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['pending', 'approved', 'rejected'] },
          { name: 'batch', labelKey: 'f.batch', relation: { endpoint: '/batches', label: (r) => r.name } },
        ]}
        columns={() => [
          {
            key: 'name', headerKey: 'f.student',
            render: (r) => (
              <div className="flex items-center gap-3">
                {r.photo ? <img src={fileUrl(r.photo)} alt="" className="h-10 w-8 rounded object-cover" /> : <Avatar name={r.fullName} />}
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{r.fullName}</p>
                  <p className="text-xs text-slate-500">{r.formNo} · {r.whatsapp}</p>
                </div>
              </div>
            ),
          },
          { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || '—' },
          { key: 'amount', headerKey: 'f.amount', render: (r) => <span className="font-semibold text-slate-900">{fmtMoney(r.payment?.amount)}</span> },
          { key: 'docs', headerKey: 'adm.documents', render: (r) => (r.documents || []).length },
          { key: 'ai', headerKey: 'adm.ai.column', render: (r) => <AiCheckBadge check={r.aiCheck} compact /> },
          { key: 'at', headerKey: 'pay.submittedAt', render: (r) => fmtDateTime(r.createdAt) },
          { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
        ]}
        rowActions={(row, ctx) => {
          reloadRef.current = ctx.reload;
          return (
            <button type="button" className="icon-btn hover:text-brand-600" onClick={() => setOpen(row)} title={t('common.details')} aria-label={t('common.details')}>
              <Eye className="h-4 w-4" />
            </button>
          );
        }}
      />
      <AdmissionModal row={open} onClose={() => setOpen(null)} onDone={(u) => { setOpen(u); reloadRef.current?.(); }} onCreated={setCreds} />
      <CredentialsModal info={creds} onClose={() => setCreds(null)} />
      <RulesModal open={rules} onClose={() => setRules(false)} />
    </>
  );
}

export default function PaymentsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState('admissions');
  // a notification can deep-link to a tab: /payments?tab=requests&status=pending
  const { search } = useLocation();
  useEffect(() => {
    const q = new URLSearchParams(search).get('tab');
    if (['admissions', 'online', 'requests', 'accounts'].includes(q)) setTab(q);
  }, [search]);
  const tabs = [['admissions', t('adm.tab')], ['online', t('pay.tabOnline')], ['requests', t('pay.tabRequests')], ['accounts', t('pay.tabAccounts')]];
  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:inline-flex sm:gap-0">
        {tabs.map(([k, label]) => (
          <button
            key={k} type="button" onClick={() => setTab(k)}
            className={cx('rounded-lg px-3 py-2 text-sm font-semibold leading-tight transition sm:px-4 sm:py-1.5', tab === k ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'admissions' ? <AdmissionsTab key="d" /> : tab === 'online' ? <OnlineTab key="o" /> : tab === 'requests' ? <RequestsTab key="r" /> : <AccountsTab key="a" />}
    </div>
  );
}
