import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck, CheckCheck, History, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Avatar, Badge, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import ExportMenu from '../components/ui/ExportMenu';
import { Select, useRelationOptions } from '../components/form/FormFields';
import { cx, fmtDateTime } from '../utils/format';

/** Today's date in India (YYYY-MM-DD), same rule as the API */
export const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const TONE = { present: 'bg-emerald-600 text-white border-emerald-600', absent: 'bg-red-600 text-white border-red-600', leave: 'bg-amber-500 text-white border-amber-500' };
const LETTER = { present: 'P', absent: 'A', leave: 'L' };

/** Batches the user may handle (the API answers 403 for others, so the list is just a convenience) */
export function BatchSelect({ value, onChange, includeAll = false }) {
  const { t } = useTranslation();
  const rel = useRelationOptions('/batches', { limit: 200 });
  const options = rel.rows.map((b) => ({ value: b._id, label: b.name }));
  return <Select value={value || ''} onChange={onChange} options={options} placeholder={includeAll ? t('mod.all') : t('mod.selectBatch')} />;
}

function MarkSheet({ batch, date }) {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [sheet, setSheet] = useState(null);
  const [marks, setMarks] = useState({});
  const [notes, setNotes] = useState({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!batch) return;
    setLoading(true);
    api
      .get('/attendance/sheet', { params: { batch, date } })
      .then((r) => {
        const d = r.data.data;
        setSheet(d);
        setMarks(Object.fromEntries(d.rows.filter((x) => x.status).map((x) => [x._id, x.status])));
        setNotes(Object.fromEntries(d.rows.filter((x) => x.note).map((x) => [x._id, x.note])));
        setReason('');
      })
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
  }, [batch, date]);
  useEffect(load, [load]);

  if (!batch) return <EmptyState title={t('mod.selectBatch')} />;
  if (!sheet || loading) return <div className="flex justify-center py-16"><Spinner className="h-7 w-7 text-brand-600" /></div>;

  const rows = sheet.rows;
  const unmarked = rows.filter((r) => !marks[r._id]).length;
  const counts = ['present', 'absent', 'leave'].map((s) => Object.values(marks).filter((v) => v === s).length);
  const isPast = date < sheet.today;

  const save = async () => {
    const records = rows.filter((r) => marks[r._id]).map((r) => ({ student: r._id, status: marks[r._id], note: notes[r._id] || '' }));
    if (!records.length) return toast.error(t('mod.att.unmarked', { n: rows.length }));
    setSaving(true);
    try {
      const r = await api.put('/attendance/sheet', { batch, date, records, reason });
      toast.success(r.data.message || t('mod.att.saved'));
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="green">{t('mod.att.present')}: {counts[0]}</Badge>
          <Badge tone="red">{t('mod.att.absent')}: {counts[1]}</Badge>
          <Badge tone="gold">{t('mod.att.leave')}: {counts[2]}</Badge>
          {unmarked > 0 && <span className="text-xs text-slate-500">{t('mod.att.unmarked', { n: unmarked })}</span>}
          {sheet.exists && <span className="text-xs text-slate-400">· {t('mod.att.lastSaved')}: {fmtDateTime(sheet.updatedAt)}{sheet.updatedBy?.name ? ` (${sheet.updatedBy.name})` : ''}</span>}
        </div>
        {sheet.canEdit && rows.length > 0 && (
          <button type="button" className="btn btn-outline" onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r._id, 'present'])))}>
            <CheckCheck className="h-4 w-4" /> {t('mod.att.markAll')}
          </button>
        )}
      </div>

      {!sheet.canEdit && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{date > sheet.today ? t('mod.att.future') : t('mod.att.locked')}</p>}

      {rows.length === 0 ? (
        <EmptyState title={t('mod.att.noStudents')} />
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {rows.map((r, i) => (
            <li key={r._id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 sm:flex-nowrap">
              <span className="w-6 shrink-0 text-right text-xs text-slate-400">{i + 1}</span>
              <Avatar name={r.name} size="h-8 w-8" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900">{r.name}</p>
                <p className="text-xs text-slate-500">{r.rollNo || r.phone || ''}</p>
              </div>
              <input
                className="input h-8 w-full text-xs sm:w-44"
                placeholder={t('mod.note')}
                value={notes[r._id] || ''}
                disabled={!sheet.canEdit}
                onChange={(e) => setNotes((n) => ({ ...n, [r._id]: e.target.value }))}
              />
              <div className="flex shrink-0 gap-1" role="radiogroup" aria-label={r.name}>
                {['present', 'absent', 'leave'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={marks[r._id] === s}
                    title={t(`mod.att.${s}`)}
                    disabled={!sheet.canEdit}
                    onClick={() => setMarks((m) => ({ ...m, [r._id]: s }))}
                    className={cx('h-8 w-9 rounded-lg border text-sm font-bold transition disabled:cursor-not-allowed', marks[r._id] === s ? TONE[s] : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50')}
                  >
                    {LETTER[s]}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}

      {sheet.canEdit && rows.length > 0 && (
        <div className="flex flex-wrap items-end justify-end gap-3">
          {isAdmin && isPast && sheet.exists && (
            <label className="min-w-0 flex-1 sm:max-w-md">
              <span className="label">{t('mod.att.reason')}</span>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('mod.att.reasonHint')} />
            </label>
          )}
          <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
            {saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} {saving ? t('mod.saving') : t('mod.save')}
          </button>
        </div>
      )}

      {sheet.corrections?.length > 0 && (
        <Card title={<span className="flex items-center gap-2"><History className="h-4 w-4" /> {t('mod.att.corrections')}</span>} bodyClass="p-0">
          <ul className="divide-y divide-slate-100 text-sm">
            {[...sheet.corrections].reverse().map((c, i) => {
              const st = rows.find((r) => String(r._id) === String(c.student));
              return (
                <li key={i} className="flex flex-wrap items-center gap-2 px-4 py-2">
                  <span className="font-medium text-slate-800">{st?.name || '—'}</span>
                  <Badge>{t(`enums.att.${c.from}`)}</Badge>→<Badge tone="gold">{t(`enums.att.${c.to}`)}</Badge>
                  <span className="text-slate-500">{c.reason}</span>
                  <span className="ml-auto text-xs text-slate-400">{c.by?.name} · {fmtDateTime(c.at)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

function TodayOverview({ onOpen }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  useEffect(() => {
    api.get('/attendance/today').then((r) => setData(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, []);
  if (!data) return <div className="flex justify-center py-16"><Spinner className="h-7 w-7 text-brand-600" /></div>;
  if (!data.rows.length) return <EmptyState title={t('mod.noData')} />;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {data.rows.map((r) => {
        const marked = r.present + r.absent + r.leave;
        const pct = marked ? Math.round((r.present / marked) * 100) : 0;
        return (
          <button key={r.batch._id} type="button" onClick={() => onOpen(r.batch._id)} className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-brand-300 hover:shadow">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate font-semibold text-slate-900">{r.batch.name}</p>
              <Badge tone={r.marked ? 'green' : 'gold'}>{r.marked ? t('mod.att.marked') : t('mod.att.notMarked')}</Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">{t('mod.att.students')}: {r.students}{r.markedBy ? ` · ${t('mod.att.markedBy')}: ${r.markedBy}` : ''}</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-sm text-slate-700">{t('mod.att.summary', { p: r.present, a: r.absent, l: r.leave })}</p>
          </button>
        );
      })}
    </div>
  );
}

function Report({ batch }) {
  const { t } = useTranslation();
  const today = istToday();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!batch) return;
    setData(null);
    api.get('/attendance/report', { params: { batch, from, to } }).then((r) => setData(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, [batch, from, to]);
  const headers = [t('mod.student'), t('mod.rollNo'), t('mod.att.present'), t('mod.att.absent'), t('mod.att.leave'), t('mod.days'), t('mod.percentage'), t('mod.att.exLeave')];
  const rows = useMemo(() => (data?.rows || []).map((r) => [r.name, r.rollNo || '', r.present, r.absent, r.leave, r.days, r.percentage ?? '', r.percentageExLeave ?? '']), [data]);
  if (!batch) return <EmptyState title={t('mod.selectBatch')} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label><span className="label">{t('mod.from')}</span><input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label><span className="label">{t('mod.to')}</span><input type="date" className="input" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="ml-auto">
          <ExportMenu title={`${t('nav.attendance')} ${data?.batch?.name || ''} ${from} – ${to}`} filename="attendance" getData={async () => ({ headers, rows })} disabled={!rows.length} />
        </div>
      </div>
      {!data ? (
        <div className="flex justify-center py-16"><Spinner className="h-7 w-7 text-brand-600" /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[[t('mod.att.daysMarked'), data.daysMarked], [t('mod.att.present'), data.totals.present], [t('mod.att.absent'), data.totals.absent], [t('mod.percentage'), data.totals.percentage != null ? `${data.totals.percentage}%` : '—']].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-slate-200 bg-white px-4 py-3"><p className="text-xs text-slate-500">{k}</p><p className="text-xl font-bold text-slate-900">{v}</p></div>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>{headers.map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r._id}>
                    <td className="px-3 py-2"><Link to={`/students/${r._id}`} className="font-medium text-slate-900 hover:text-brand-700">{r.name}</Link></td>
                    <td className="px-3 py-2 text-slate-500">{r.rollNo || '—'}</td>
                    <td className="px-3 py-2">{r.present}</td>
                    <td className="px-3 py-2">{r.absent}</td>
                    <td className="px-3 py-2">{r.leave}</td>
                    <td className="px-3 py-2">{r.days}</td>
                    <td className="px-3 py-2">
                      {r.percentage == null ? '—' : <span className={cx('font-semibold', r.percentage < 75 ? 'text-red-600' : 'text-emerald-700')}>{r.percentage}%</span>}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{r.percentageExLeave == null ? '—' : `${r.percentageExLeave}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default function Attendance() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'mark';
  const [batch, setBatch] = useState(params.get('batch') || '');
  const [date, setDate] = useState(istToday());
  const setTab = (k) => setParams((p) => { p.set('tab', k); return p; }, { replace: true });
  const openBatch = (id) => { setBatch(id); setDate(istToday()); setTab('mark'); };

  return (
    <div className="fade-in space-y-5">
      <PageHeader title={t('nav.attendance')} subtitle={t('mod.att.sub')} />
      <div className="flex flex-wrap items-center gap-2">
        {['mark', 'today', 'report'].map((k) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cx('rounded-full px-4 py-1.5 text-sm font-medium transition', tab === k ? 'bg-brand-700 text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-orange-50')}>
            {t(`mod.att.tab${k[0].toUpperCase()}${k.slice(1)}`)}
          </button>
        ))}
      </div>
      {tab !== 'today' && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64"><span className="label">{t('mod.batch')}</span><BatchSelect value={batch} onChange={setBatch} /></div>
          {tab === 'mark' && (
            <label>
              <span className="label">{t('mod.date')}</span>
              <span className="flex items-center gap-2">
                <input type="date" className="input" value={date} max={istToday()} onChange={(e) => setDate(e.target.value || istToday())} />
                {date !== istToday() && <button type="button" className="btn btn-outline" onClick={() => setDate(istToday())}><CalendarCheck className="h-4 w-4" /> {t('mod.today')}</button>}
              </span>
            </label>
          )}
        </div>
      )}
      {tab === 'mark' && <MarkSheet batch={batch} date={date} />}
      {tab === 'today' && <TodayOverview onOpen={openBatch} />}
      {tab === 'report' && <Report batch={batch} />}
    </div>
  );
}
