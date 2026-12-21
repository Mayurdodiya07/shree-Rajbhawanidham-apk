import { useEffect, useState } from 'react';
import { BellRing, Search, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import useList from '../hooks/useList';
import { Badge, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/ui/Pagination';
import { LANG_CHIPS, Select } from '../components/form/FormFields';
import { cx, fmtDateTime, loc } from '../utils/format';
import { BatchSelect } from './Attendance';

const TYPES = ['general', 'notice', 'test', 'exam', 'material', 'fee', 'live', 'assignment', 'attendance', 'event', 'doubt', 'reminder'];
const ROUTES = ['notifications', 'notice', 'test', 'material', 'live', 'assignment', 'fees', 'attendance', 'calendar', 'doubt', 'quiz'];
const STATUS_TONE = { sent: 'green', partial: 'amber', failed: 'red', not_configured: 'slate', no_devices: 'slate', queued: 'blue' };

function Compose({ onSent }) {
  const { t } = useTranslation();
  const [lang, setLang] = useState('en');
  const [v, setV] = useState({ type: 'general', title: { en: '', gu: '', hi: '' }, body: { en: '', gu: '', hi: '' }, target: { kind: 'all', batch: '', students: [] }, data: { route: 'notifications' } });
  const [roster, setRoster] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (v.target.kind !== 'students') return;
    api.get('/students', { params: { status: 'active', limit: 100, ...(v.target.batch ? { batch: v.target.batch } : {}) } }).then((r) => setRoster(r.data.data)).catch(() => setRoster([]));
  }, [v.target.kind, v.target.batch]);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/push', v);
      toast.success(r.data.message);
      setV((s) => ({ ...s, title: { en: '', gu: '', hi: '' }, body: { en: '', gu: '', hi: '' } }));
      onSent();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const setL = (k, val) => setV((s) => ({ ...s, [k]: { ...s[k], [lang]: val } }));
  const setTarget = (patch) => setV((s) => ({ ...s, target: { ...s.target, ...patch } }));
  return (
    <Card title={<span className="flex items-center gap-2"><BellRing className="h-4 w-4" /> {t('mod.ntf.compose')}</span>}>
      <div className="space-y-4">
        <div className="flex gap-1">
          {LANG_CHIPS.map((c) => (
            <button key={c.code} type="button" onClick={() => setLang(c.code)} className={cx('rounded-full px-3 py-1 text-xs font-semibold ring-1', lang === c.code ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>
              {c.label}{(v.title[c.code] || '').trim() ? ' ✓' : ''}
            </button>
          ))}
        </div>
        <label className="block"><span className="label">{t('mod.ntf.titleL')} ({lang.toUpperCase()}){lang === 'en' ? ' *' : ''}</span><input className="input" maxLength={120} value={v.title[lang]} onChange={(e) => setL('title', e.target.value)} /></label>
        <label className="block"><span className="label">{t('mod.ntf.bodyL')} ({lang.toUpperCase()})</span><textarea className="input" rows={3} maxLength={500} value={v.body[lang]} onChange={(e) => setL('body', e.target.value)} /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><span className="label">{t('mod.ntf.type')}</span><Select value={v.type} onChange={(x) => setV({ ...v, type: x })} options={TYPES.map((x) => ({ value: x, label: t(`enums.pushType.${x}`) }))} /></div>
          <div><span className="label">{t('mod.ntf.target')}</span><Select value={v.target.kind} onChange={(x) => setTarget({ kind: x, students: [] })} options={['all', 'batch', 'students'].map((x) => ({ value: x, label: t(`enums.pushTarget.${x}`) }))} /></div>
          <div><span className="label">{t('mod.ntf.opens')}</span><Select value={v.data.route} onChange={(x) => setV({ ...v, data: { route: x } })} options={ROUTES.map((x) => ({ value: x, label: t(`mod.ntf.routes.${x}`) }))} /></div>
        </div>
        {v.target.kind !== 'all' && <div className="sm:w-64"><span className="label">{t('mod.batch')}</span><BatchSelect includeAll={v.target.kind === 'students'} value={v.target.batch} onChange={(b) => setTarget({ batch: b, students: [] })} /></div>}
        {v.target.kind === 'students' && (
          <ul className="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
            {roster.map((s) => (
              <li key={s._id}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-orange-50">
                  <input type="checkbox" checked={v.target.students.includes(s._id)} onChange={(e) => setTarget({ students: e.target.checked ? [...v.target.students, s._id] : v.target.students.filter((x) => x !== s._id) })} />
                  {s.name} <span className="text-xs text-slate-400">{s.rollNo}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary" disabled={busy || !v.title.en.trim()} onClick={send}>{busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} {t('mod.ntf.send')}</button>
        </div>
      </div>
    </Card>
  );
}

export default function Notifications() {
  const { t, i18n } = useTranslation();
  const { isAdmin } = useAuth();
  const list = useList('/push', { limit: 15 });
  const [status, setStatus] = useState(null);
  useEffect(() => {
    api.get('/push/status').then((r) => setStatus(r.data.data)).catch(() => {});
  }, []);
  const targetText = (n) => (n.target?.kind === 'batch' ? n.target.batch?.name : n.target?.kind === 'students' ? (n.target.students || []).map((s) => s.name).join(', ') : t('enums.pushTarget.all'));
  return (
    <div className="fade-in space-y-5">
      <PageHeader title={t('nav.notifications')} subtitle={t('mod.ntf.sub')} />
      {status && (
        <p className={cx('rounded-xl border px-4 py-3 text-sm', status.configured ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800')}>
          {status.configured ? t('mod.ntf.configured', { p: status.projectId }) : t('mod.ntf.notConfigured')}
          {status.configured && status.dryRun && <span className="block">{t('mod.ntf.dryRunOn')}</span>}
          {status.error && <span className="block text-xs">{status.error}</span>}
        </p>
      )}
      {isAdmin && <Compose onSent={list.reload} />}
      <Card title={t('mod.ntf.history')} bodyClass="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder={t('mod.search')} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
          </div>
          <div className="w-full sm:w-44"><Select value={list.filters.type || ''} onChange={(x) => list.setFilter('type', x)} placeholder={`${t('mod.ntf.type')}: ${t('mod.all')}`} options={TYPES.map((x) => ({ value: x, label: t(`enums.pushType.${x}`) }))} /></div>
          <div className="w-full sm:w-40"><Select value={list.filters.auto || ''} onChange={(x) => list.setFilter('auto', x)} placeholder={t('mod.all')} options={[{ value: '1', label: t('mod.ntf.auto') }, { value: '0', label: t('mod.ntf.manual') }]} /></div>
        </div>
        {list.loading && !list.rows.length ? <div className="flex justify-center py-12"><Spinner className="h-7 w-7 text-brand-600" /></div> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : (
          <ul className="divide-y divide-slate-100">
            {list.rows.map((n) => (
              <li key={n._id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-900">{loc(n.title, i18n.language)}</span>
                  <Badge tone="violet">{t(`enums.pushType.${n.type}`)}</Badge>
                  <Badge tone={STATUS_TONE[n.status]}>{t(`enums.pushStatus.${n.status}`)}</Badge>
                  {n.auto && <Badge>{t('mod.ntf.auto')}</Badge>}
                  {n.dryRun && <Badge tone="amber">{t('mod.ntf.dryRun')}</Badge>}
                  <span className="ml-auto text-xs text-slate-400">{fmtDateTime(n.createdAt)}{n.createdBy?.name ? ` · ${n.createdBy.name}` : ''}</span>
                </div>
                {loc(n.body, i18n.language) && <p className="mt-1 text-sm text-slate-600">{loc(n.body, i18n.language)}</p>}
                <p className="mt-1 text-xs text-slate-500">
                  {t('mod.ntf.target')}: {targetText(n)} · {t('mod.ntf.recipients')}: {n.stats?.recipients ?? 0} · {t('mod.ntf.devices')}: {n.stats?.devices ?? 0} · {t('mod.ntf.success')}: {n.stats?.success ?? 0} · {t('mod.ntf.failure')}: {n.stats?.failure ?? 0}
                </p>
                {n.failures?.length > 0 && <p className="mt-1 text-xs text-red-600">{t('mod.ntf.failures')}: {n.failures.map((f) => `${f.code} ×${f.count}`).join(', ')}</p>}
              </li>
            ))}
          </ul>
        )}
        <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      </Card>
    </div>
  );
}
