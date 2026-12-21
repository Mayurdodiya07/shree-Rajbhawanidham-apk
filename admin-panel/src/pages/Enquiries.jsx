import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Eye, MessageSquarePlus, Pencil, Phone, Plus, Search, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import useList from '../hooks/useList';
import { Badge, Card, EmptyState, PageHeader, Spinner, Toggle } from '../components/ui';
import Modal, { ConfirmDialog } from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import ExportMenu from '../components/ui/ExportMenu';
import CredentialsModal from '../components/CredentialsModal';
import { Select } from '../components/form/FormFields';
import { fetchAll } from '../utils/exporter';
import { cx, fmtDate, fmtDateTime, toDateInput } from '../utils/format';
import { fmtPhone } from '../utils/phone';
import { BatchSelect } from './Attendance';

const STATUSES = ['new', 'contacted', 'follow_up', 'interested', 'not_interested', 'converted', 'closed'];
const SOURCES = ['registration', 'interview', 'walk_in', 'phone', 'website', 'app', 'other'];
const TONE = { new: 'blue', contacted: 'violet', follow_up: 'amber', interested: 'green', not_interested: 'slate', converted: 'brand', closed: 'slate' };
const StatusBadge = ({ s }) => {
  const { t } = useTranslation();
  return <Badge tone={TONE[s]}>{t(`enums.enqStatus.${s}`)}</Badge>;
};

/* ---------- add / edit ---------- */
function EnquiryForm({ row, onClose, onSaved }) {
  const { t } = useTranslation();
  const [v, setV] = useState(() => ({
    fullName: row?.fullName || '', mobile: row?.mobile || '', whatsapp: row?.whatsapp || '', email: row?.email || '', city: row?.city || '',
    gender: row?.gender || '', birthDate: row?.birthDate ? toDateInput(row.birthDate) : '', education: row?.education || '', examTarget: row?.examTarget || '',
    source: row?.source || 'walk_in', batch: row?.batch?._id || row?.batch || '', status: row?.status || 'new', remarks: row?.remarks || '',
    currentAddress: row?.currentAddress || '', guardianMobile: row?.guardianMobile || '', nextFollowUpAt: row?.nextFollowUpAt ? toDateInput(row.nextFollowUpAt) : '', aadhaar: '',
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));
  const save = async () => {
    setBusy(true);
    try {
      const payload = { ...v };
      if (!payload.aadhaar) delete payload.aadhaar; // keep the stored number unless a new one is typed
      if (row?.status === 'converted') delete payload.status;
      const r = row ? await api.put(`/enquiries/${row._id}`, payload) : await api.post('/enquiries', payload);
      toast.success(r.data.message);
      onSaved(r.data.data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  // plain function (not a component) so inputs keep focus while typing
  const field = (k, label, type = 'text', span = false) => (
    <label key={k} className={span ? 'sm:col-span-2' : ''}><span className="label">{label}</span><input type={type} className="input" value={v[k]} onChange={set(k)} /></label>
  );
  return (
    <Modal open onClose={onClose} size="lg" title={row ? t('mod.enq.edit') : t('mod.enq.add')}
      footer={<><button type="button" className="btn btn-outline" onClick={onClose}>{t('mod.cancel')}</button><button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? t('mod.saving') : t('mod.save')}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('fullName', `${t('mod.enq.fullName')} *`, 'text', true)}
        {field('mobile', t('mod.enq.mobile'), 'tel', false)}
        {field('whatsapp', t('mod.enq.whatsapp'), 'tel', false)}
        {field('email', t('mod.enq.email'), 'email', false)}
        {field('city', t('mod.enq.city'), 'text', false)}
        {field('gender', t('mod.enq.gender'), 'text', false)}
        {field('birthDate', t('mod.enq.birthDate'), 'date', false)}
        {field('education', t('mod.enq.education'), 'text', true)}
        {field('examTarget', t('mod.enq.examTarget'), 'text', false)}
        {field('guardianMobile', `${t('mod.enq.guardian')} · ${t('mod.enq.mobile')}`, 'tel', false)}
        <div><span className="label">{t('mod.enq.source')}</span><Select value={v.source} onChange={set('source')} options={SOURCES.map((s) => ({ value: s, label: t(`enums.enqSource.${s}`) }))} /></div>
        <div><span className="label">{t('mod.enq.batch')}</span><BatchSelect value={v.batch} onChange={set('batch')} /></div>
        {row?.status !== 'converted' && <div><span className="label">{t('mod.status')}</span><Select value={v.status} onChange={set('status')} options={STATUSES.filter((s) => s !== 'converted').map((s) => ({ value: s, label: t(`enums.enqStatus.${s}`) }))} /></div>}
        {field('nextFollowUpAt', t('mod.enq.nextFollowUp'), 'date', false)}
        {field('currentAddress', t('mod.enq.address'), 'text', true)}
        <label className="sm:col-span-2"><span className="label">{t('mod.enq.remarks')}</span><textarea className="input" rows={2} value={v.remarks} onChange={set('remarks')} /></label>
        <label className="sm:col-span-2">
          <span className="label">{t('mod.enq.aadhaarInput')}</span>
          <input className="input" inputMode="numeric" autoComplete="off" value={v.aadhaar} onChange={set('aadhaar')} placeholder={row?.aadhaar || ''} />
          <span className="mt-1 block text-xs text-slate-500">{t('mod.enq.aadhaarHint')}</span>
        </label>
      </div>
    </Modal>
  );
}

/* ---------- convert ---------- */
function ConvertForm({ row, onClose, onDone }) {
  const { t } = useTranslation();
  const [v, setV] = useState({ batch: row.batch?._id || '', password: '', years: 3, createFee: true });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/enquiries/${row._id}/convert`, v);
      toast.success(r.data.message);
      onDone(r.data.credentials);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={`${t('mod.enq.convert')} · ${row.fullName}`} subtitle={t('mod.enq.convertSub')}
      footer={<><button type="button" className="btn btn-outline" onClick={onClose}>{t('mod.cancel')}</button><button type="button" className="btn btn-primary" disabled={busy || !v.batch} onClick={go}><UserPlus className="h-4 w-4" /> {t('mod.enq.convert')}</button></>}>
      <div className="space-y-4">
        <div><span className="label">{t('mod.batch')} *</span><BatchSelect value={v.batch} onChange={(b) => setV({ ...v, batch: b })} /></div>
        <label className="block"><span className="label">{t('mod.enq.password')}</span><input className="input" value={v.password} placeholder={t('mod.enq.passwordHint')} onChange={(e) => setV({ ...v, password: e.target.value })} /></label>
        <label className="block"><span className="label">{t('mod.enq.years')}</span><input type="number" min={1} max={10} className="input" value={v.years} onChange={(e) => setV({ ...v, years: e.target.value })} /></label>
        <div className="flex items-center gap-3"><Toggle checked={v.createFee} onChange={(x) => setV({ ...v, createFee: x })} /><span className="text-sm text-slate-700">{t('mod.enq.createFee')}</span></div>
        <p className="text-xs text-slate-500">{t('mod.enq.mobile')}: {fmtPhone(row.mobile || row.whatsapp || '') || '—'}</p>
      </div>
    </Modal>
  );
}

/* ---------- detail ---------- */
function Detail({ id, onClose, onChanged }) {
  const { t } = useTranslation();
  const [e, setE] = useState(null);
  const [aadhaar, setAadhaar] = useState('');
  const [f, setF] = useState({ note: '', status: '', nextFollowUpAt: '' });
  const [editing, setEditing] = useState(false);
  const [converting, setConverting] = useState(false);
  const [creds, setCreds] = useState(null);
  const load = () => api.get(`/enquiries/${id}`).then((r) => setE(r.data.data)).catch((x) => toast.error(errMsg(x)));
  useEffect(() => {
    load();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const addFollow = async () => {
    try {
      const r = await api.post(`/enquiries/${id}/follow-ups`, f);
      setE(r.data.data);
      setF({ note: '', status: '', nextFollowUpAt: '' });
      toast.success(r.data.message);
      onChanged();
    } catch (x) {
      toast.error(errMsg(x));
    }
  };
  const reveal = async () => {
    try {
      setAadhaar((await api.get(`/enquiries/${id}/aadhaar`)).data.data.aadhaar);
    } catch (x) {
      toast.error(errMsg(x));
    }
  };
  if (!e) return <Modal open onClose={onClose} title="…"><div className="flex justify-center py-10"><Spinner className="h-7 w-7 text-brand-600" /></div></Modal>;
  const info = [
    [t('mod.enq.mobile'), e.mobile && <a href={`tel:${e.mobile}`} className="text-brand-700">{fmtPhone(e.mobile)}</a>],
    [t('mod.enq.whatsapp'), e.whatsapp && <a href={`https://wa.me/91${e.whatsapp}`} target="_blank" rel="noreferrer" className="text-brand-700">{fmtPhone(e.whatsapp)}</a>],
    [t('mod.enq.email'), e.email], [t('mod.enq.city'), e.city], [t('mod.enq.gender'), e.gender], [t('mod.enq.birthDate'), e.birthDate && fmtDate(e.birthDate)],
    [t('mod.enq.education'), e.education], [t('mod.enq.examTarget'), e.examTarget], [t('mod.enq.batch'), e.batch?.name],
    [t('mod.enq.source'), t(`enums.enqSource.${e.source}`)], [`${t('mod.enq.guardian')}`, [e.guardianOccupation, e.guardianMobile && fmtPhone(e.guardianMobile)].filter(Boolean).join(' · ')],
    [t('mod.enq.address'), e.currentAddress || e.permanentAddress],
    [t('mod.enq.facilities'), e.facilities && ['library', 'meal', 'hostel'].filter((k) => e.facilities[k]).map((k) => t(`mod.enq.${k}`)).join(', ')],
    [t('mod.enq.remarks'), e.remarks],
  ].filter(([, val]) => val);
  const extra = Object.entries(e.extra || {}).filter(([, val]) => val !== undefined && val !== null && val !== '');
  return (
    <>
      <Modal open onClose={onClose} size="lg" title={e.fullName} subtitle={`${t('mod.enq.created')}: ${fmtDateTime(e.createdAt)}${e.legacy?.collection ? ` · ${t('mod.enq.imported')}` : ''}`}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> {t('mod.edit')}</button>
            {e.status !== 'converted' ? (
              <button type="button" className="btn btn-primary" onClick={() => setConverting(true)}><UserPlus className="h-4 w-4" /> {t('mod.enq.convert')}</button>
            ) : e.student && (
              <Link to={`/students/${e.student._id}`} className="btn btn-primary">{t('mod.enq.openStudent')}</Link>
            )}
          </>
        }>
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge s={e.status} />
            {e.nextFollowUpAt && <Badge tone="amber">{t('mod.enq.nextFollowUp')}: {fmtDate(e.nextFollowUpAt)}</Badge>}
            {e.student && <Badge tone="brand">{t('mod.enq.converted')}: {e.student.name} {e.student.rollNo}</Badge>}
          </div>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {info.map(([k, val]) => (
              <div key={k} className="flex gap-2"><dt className="w-32 shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 break-words text-slate-800">{val}</dd></div>
            ))}
            {e.aadhaar && (
              <div className="flex items-center gap-2">
                <dt className="w-32 shrink-0 text-slate-500">{t('mod.enq.aadhaar')}</dt>
                <dd className="flex items-center gap-2 font-mono text-slate-800">
                  {aadhaar || e.aadhaar}
                  {!aadhaar && <button type="button" className="icon-btn hover:text-brand-700" title={t('mod.enq.showAadhaar')} onClick={reveal}><Eye className="h-4 w-4" /></button>}
                  <ShieldCheck className="h-4 w-4 text-emerald-600" title={t('mod.enq.aadhaarHint')} />
                </dd>
              </div>
            )}
          </dl>
          {extra.length > 0 && (
            <details className="rounded-xl bg-slate-50 px-4 py-2 text-sm">
              <summary className="cursor-pointer font-medium text-slate-700">{t('mod.enq.other')}</summary>
              <dl className="mt-2 grid gap-1 sm:grid-cols-2">{extra.map(([k, val]) => <div key={k} className="flex gap-2"><dt className="w-40 shrink-0 text-slate-500">{k}</dt><dd className="text-slate-800">{String(val)}</dd></div>)}</dl>
            </details>
          )}

          <div>
            <h4 className="mb-2 text-sm font-semibold text-slate-900">{t('mod.enq.followUps')}</h4>
            {e.status !== 'converted' && (
              <div className="mb-3 grid gap-2 rounded-xl border border-orange-100 bg-orange-50/50 p-3 sm:grid-cols-[1fr_170px_150px_auto]">
                <input className="input" placeholder={t('mod.enq.followNote')} value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} />
                <Select value={f.status} onChange={(s) => setF({ ...f, status: s })} placeholder={t('mod.status')} options={STATUSES.filter((s) => s !== 'converted').map((s) => ({ value: s, label: t(`enums.enqStatus.${s}`) }))} />
                <input type="date" className="input" title={t('mod.enq.nextFollowUp')} value={f.nextFollowUpAt} onChange={(x) => setF({ ...f, nextFollowUpAt: x.target.value })} />
                <button type="button" className="btn btn-primary" disabled={!f.note.trim()} onClick={addFollow}><MessageSquarePlus className="h-4 w-4" /> {t('mod.enq.addFollowUp')}</button>
              </div>
            )}
            <ol className="space-y-2 border-l-2 border-orange-100 pl-4">
              {[...(e.followUps || [])].reverse().map((x, i) => (
                <li key={i} className="text-sm">
                  <p className="text-slate-800">{x.note}</p>
                  <p className="text-xs text-slate-500">{fmtDateTime(x.at)}{x.by?.name ? ` · ${x.by.name}` : ''}{x.status ? ` · ${t(`enums.enqStatus.${x.status}`, x.status)}` : ''}{x.nextFollowUpAt ? ` · → ${fmtDate(x.nextFollowUpAt)}` : ''}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </Modal>
      {editing && <EnquiryForm row={e} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); onChanged(); }} />}
      {converting && <ConvertForm row={e} onClose={() => setConverting(false)} onDone={(c) => { setConverting(false); setCreds(c); load(); onChanged(); }} />}
      {creds && <CredentialsModal info={creds} onClose={() => setCreds(null)} />}
    </>
  );
}

export default function Enquiries() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const list = useList('/enquiries', { limit: 20, filters: { status: params.get('status') || '', due: params.get('due') || '' } });
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState(null);
  const s = list.extra.summary || {};

  const remove = async () => {
    try {
      const r = await api.delete(`/enquiries/${del._id}`);
      toast.success(r.data.message);
      setDel(null);
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const exportData = async () => {
    const rows = await fetchAll('/enquiries', { ...list.filters, q: list.q });
    return {
      headers: [t('mod.enq.fullName'), t('mod.enq.mobile'), t('mod.enq.email'), t('mod.enq.city'), t('mod.enq.examTarget'), t('mod.enq.source'), t('mod.status'), t('mod.enq.nextFollowUp'), t('mod.enq.created')],
      rows: rows.map((r) => [r.fullName, r.mobile || '', r.email || '', r.city || '', r.examTarget || '', t(`enums.enqSource.${r.source}`), t(`enums.enqStatus.${r.status}`), r.nextFollowUpAt ? fmtDate(r.nextFollowUpAt) : '', fmtDate(r.createdAt)]),
    };
  };

  return (
    <div className="fade-in space-y-5">
      <PageHeader title={t('nav.enquiries')} subtitle={t('mod.enq.sub')} actions={<><ExportMenu title={t('nav.enquiries')} filename="enquiries" getData={exportData} /><button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> {t('mod.enq.add')}</button></>} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { list.setFilter('status', ''); list.setFilter('due', ''); }} className={cx('rounded-full px-3 py-1 text-sm ring-1', !list.filters.status && !list.filters.due ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>{t('mod.all')} · {s.total ?? '…'}</button>
        <button type="button" onClick={() => { list.setFilter('due', list.filters.due ? '' : '1'); list.setFilter('status', ''); }} className={cx('rounded-full px-3 py-1 text-sm ring-1', list.filters.due ? 'bg-amber-500 text-white ring-amber-500' : 'bg-white text-amber-700 ring-amber-200')}>{t('mod.enq.dueToday')} · {s.dueFollowUps ?? 0}</button>
        {STATUSES.map((st) => (
          <button key={st} type="button" onClick={() => { list.setFilter('status', list.filters.status === st ? '' : st); list.setFilter('due', ''); }} className={cx('rounded-full px-3 py-1 text-sm ring-1', list.filters.status === st ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>
            {t(`enums.enqStatus.${st}`)} · {s[st] ?? 0}
          </button>
        ))}
      </div>
      <Card bodyClass="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder={t('mod.search')} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
          </div>
          <div className="w-full sm:w-48"><Select value={list.filters.source || ''} onChange={(v) => list.setFilter('source', v)} placeholder={`${t('mod.enq.source')}: ${t('mod.all')}`} options={SOURCES.map((x) => ({ value: x, label: t(`enums.enqSource.${x}`) }))} /></div>
          <div className="w-full sm:w-48"><BatchSelect includeAll value={list.filters.batch} onChange={(v) => list.setFilter('batch', v)} /></div>
        </div>
        {list.loading && !list.rows.length ? <div className="flex justify-center py-12"><Spinner className="h-7 w-7 text-brand-600" /></div> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : (
          <ul className="divide-y divide-slate-100">
            {list.rows.map((r) => (
              <li key={r._id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-orange-50/40">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(r._id)}>
                  <p className="truncate font-medium text-slate-900">{r.fullName}</p>
                  <p className="truncate text-xs text-slate-500">{[r.mobile && fmtPhone(r.mobile), r.city, r.examTarget, t(`enums.enqSource.${r.source}`)].filter(Boolean).join(' · ')}</p>
                </button>
                <div className="flex items-center gap-2">
                  {r.nextFollowUpAt && <span className={cx('text-xs', new Date(r.nextFollowUpAt) <= new Date() ? 'font-semibold text-amber-700' : 'text-slate-500')}>{fmtDate(r.nextFollowUpAt)}</span>}
                  <StatusBadge s={r.status} />
                  {r.mobile && <a href={`tel:${r.mobile}`} className="icon-btn hover:text-brand-700" title={t('mod.enq.mobile')}><Phone className="h-4 w-4" /></a>}
                  <button type="button" className="icon-btn hover:text-red-600" title={t('mod.delete')} onClick={() => setDel(r)}><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      </Card>
      {open && <Detail id={open} onClose={() => setOpen(null)} onChanged={list.reload} />}
      {adding && <EnquiryForm onClose={() => setAdding(false)} onSaved={(row) => { setAdding(false); list.reload(); if (row?._id) setOpen(row._id); }} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} title={t('mod.delete')} message={t('mod.enq.deleteQ')} />
    </div>
  );
}
