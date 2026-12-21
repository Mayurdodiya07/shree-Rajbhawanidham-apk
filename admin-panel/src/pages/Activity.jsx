import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity as ActivityIcon, ArrowDown, ArrowUp, Flame, Lock, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api, { errMsg } from '../api/client';
import { Avatar, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { cx, fmtDate } from '../utils/format';
import { BatchSelect } from './Attendance';
import { addDays, fmtDur, hours, istDay, pctText, RangePicker, Tile } from '../components/activity/activityUi';

const COLS = [
  { key: 'studySeconds', label: 'totalStudy', fmt: (r) => fmtDur(r.studySeconds) },
  { key: 'studyDays', label: 'daysCol', fmt: (r) => r.studyDays },
  { key: 'timerSeconds', label: 'timer', fmt: (r) => `${fmtDur(r.timerSeconds)}${r.timerSessions ? ` · ${r.timerSessions}` : ''}` },
  { key: 'targetMetDays', label: 'targetCol', fmt: (r) => (r.targetMinutes ? `${r.targetMetDays} · ${fmtDur(r.targetMinutes * 60)}` : '—') },
  { key: 'answered', label: 'practice', fmt: (r) => (r.answered ? `${r.answered} (✓${r.correct} ✗${r.wrong})` : '0') },
  { key: 'accuracy', label: 'accuracy', fmt: (r) => pctText(r.accuracy) },
  { key: 'studyStreak', label: 'streakCol', fmt: (r) => `${r.studyStreak} / ${r.quizStreak}` },
  { key: 'lastActive', label: 'lastActive', fmt: (r) => (r.lastActive ? fmtDate(r.lastActive) : '—') },
];

/** Admin only: study + practice activity of every student, with date / batch filters and a batch summary. */
export default function Activity() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [range, setRange] = useState({ from: addDays(istDay(), -6), to: istDay() });
  const [batch, setBatch] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ key: 'studySeconds', dir: -1 });
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    const h = setTimeout(() => {
      api
        .get('/activity/overview', { params: { ...range, ...(batch ? { batch } : {}), ...(q.trim() ? { q: q.trim() } : {}) } })
        .then((r) => alive && setD(r.data.data))
        .catch((e) => alive && setError(errMsg(e)));
    }, q ? 300 : 0);
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [range, batch, q]);

  const rows = useMemo(() => {
    const list = [...(d?.students || [])];
    const v = (r) => (sort.key === 'lastActive' ? (r.lastActive ? Date.parse(r.lastActive) : 0) : r[sort.key] ?? -1);
    return list.sort((a, b) => (v(a) > v(b) ? 1 : v(a) < v(b) ? -1 : 0) * sort.dir);
  }, [d, sort]);
  const trend = (d?.trend || []).map((x) => ({ day: x.day.slice(5), hours: hours(x.studySeconds) }));
  const T = d?.totals;

  return (
    <div className="fade-in space-y-4">
      <PageHeader title={<span className="flex items-center gap-2"><ActivityIcon className="h-6 w-6 text-brand-700" /> {t('nav.activity')}</span>} subtitle={t('plus.act.sub')} />
      <div className="card flex flex-wrap items-center gap-3 p-3">
        <RangePicker value={range} onChange={setRange} />
        <div className="w-full sm:w-56"><BatchSelect includeAll value={batch} onChange={setBatch} /></div>
        <div className="relative w-full sm:ml-auto sm:w-60">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder={t('plus.act.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-slate-500"><Lock className="h-3.5 w-3.5" /> {t('plus.act.privacy')}</p>

      {error && <EmptyState title={t('common.error')} description={error} />}
      {!d && !error && <div className="flex justify-center p-10"><Spinner /></div>}

      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile label={t('plus.act.students')} value={T.students} sub={t('plus.act.activeN', { n: T.activeStudents })} />
            <Tile label={t('plus.act.totalStudy')} value={fmtDur(T.studySeconds)} sub={t('plus.act.perStudent', { v: fmtDur(T.students ? T.studySeconds / T.students : 0) })} tone="brand" />
            <Tile label={t('plus.act.timer')} value={fmtDur(T.timerSeconds)} />
            <Tile label={t('plus.act.rounds')} value={T.practiceRounds} sub={t('plus.act.answeredShort', { n: T.answered })} />
            <Tile label={t('plus.act.practiceAcc')} value={pctText(T.accuracy)} tone="blue" />
            <Tile label={t('plus.act.range')} value={t('plus.act.daysN', { n: d.range.days })} sub={`${fmtDate(d.range.from)} – ${fmtDate(d.range.to)}`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <Card title={t('plus.act.trend')} className="lg:col-span-3">
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} minTickGap={12} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} unit="h" />
                    <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} formatter={(v) => [`${v} h`, t('plus.act.totalStudy')]} />
                    <Area type="monotone" dataKey="hours" stroke="#ea6a0f" fill="#fed7aa" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card title={t('plus.act.byBatch')} className="lg:col-span-2" bodyClass="p-0">
              <ul className="divide-y divide-slate-100">
                {d.batches.map((b) => (
                  <li key={b.batch?._id || 'none'}>
                    <button type="button" onClick={() => setBatch(b.batch?._id || '')} className="w-full px-4 py-2.5 text-left hover:bg-orange-50">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-semibold text-slate-800">{b.batch?.name || t('plus.act.noBatch')}</span>
                        <span className="shrink-0 font-semibold text-brand-700">{fmtDur(b.studySeconds)}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {t('plus.act.batchLine', { a: b.activeStudents, n: b.students, avg: fmtDur(b.avgStudySecondsPerStudent), acc: pctText(b.accuracy) })}
                        {b.targetMetPercent !== null ? ` · ${t('plus.act.targetPct', { p: b.targetMetPercent })}` : ''}
                      </p>
                    </button>
                  </li>
                ))}
                {d.batches.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('plus.act.noStudents')}</li>}
              </ul>
            </Card>
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t('plus.doubts.student')}</th>
                  {COLS.map((c) => (
                    <th key={c.key} className="px-3 py-2.5">
                      <button type="button" className="inline-flex items-center gap-1 font-semibold hover:text-brand-700" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? -s.dir : -1 }))}>
                        {t(`plus.act.${c.label}`)}
                        {sort.key === c.key && (sort.dir < 0 ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r._id} className="cursor-pointer hover:bg-orange-50" onClick={() => nav(`/students/${r._id}?tab=activity`)}>
                    <td className="px-4 py-2.5">
                      <Link to={`/students/${r._id}?tab=activity`} className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <Avatar name={r.name} size="h-8 w-8 text-xs" />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-900">{r.name}</span>
                          <span className="block text-xs text-slate-400">{r.rollNo}{r.batch ? ` · ${r.batch.name}` : ''}</span>
                        </span>
                      </Link>
                    </td>
                    {COLS.map((c) => (
                      <td key={c.key} className={cx('px-3 py-2.5', c.key === 'accuracy' && r.accuracy !== null && (r.accuracy >= 60 ? 'font-semibold text-emerald-700' : 'font-semibold text-red-600'))}>
                        {c.key === 'studyStreak' ? <span className="inline-flex items-center gap-1">{r.studyStreak > 0 && <Flame className="h-3.5 w-3.5 text-orange-500" />}{c.fmt(r)}</span> : c.fmt(r)}
                      </td>
                    ))}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={COLS.length + 1} className="p-8 text-center text-slate-500">{t('plus.act.noStudents')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">{t('plus.act.tableNote')}</p>
        </>
      )}
    </div>
  );
}

/** Dashboard card (admin): batch-wise study activity of the last 7 days */
export function ActivityBatchCard() {
  const { t } = useTranslation();
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.get('/activity/overview', { params: { from: addDays(istDay(), -6), to: istDay() } }).then((r) => setD(r.data.data)).catch(() => setFailed(true));
  }, []);
  if (failed) return null;
  return (
    <Card title={t('plus.act.dashTitle')} action={<Link to="/activity" className="text-xs font-medium text-brand-700 hover:underline">{t('common.viewAll')}</Link>} bodyClass="p-0">
      {!d ? (
        <div className="flex justify-center p-6"><Spinner /></div>
      ) : (
        <>
          <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 text-center">
            <div className="p-3"><p className="text-lg font-bold text-slate-900">{d.totals.activeStudents}<span className="text-sm text-slate-400">/{d.totals.students}</span></p><p className="text-xs text-slate-500">{t('plus.act.activeStudents')}</p></div>
            <div className="p-3"><p className="text-lg font-bold text-brand-700">{fmtDur(d.totals.studySeconds)}</p><p className="text-xs text-slate-500">{t('plus.act.totalStudy')}</p></div>
            <div className="p-3"><p className="text-lg font-bold text-blue-700">{pctText(d.totals.accuracy)}</p><p className="text-xs text-slate-500">{t('plus.act.practiceAcc')}</p></div>
          </div>
          <ul className="divide-y divide-slate-100">
            {d.batches.map((b) => (
              <li key={b.batch?._id || 'none'} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{b.batch?.name || t('plus.act.noBatch')}</p>
                  <p className="text-xs text-slate-500">{t('plus.act.batchLine', { a: b.activeStudents, n: b.students, avg: fmtDur(b.avgStudySecondsPerStudent), acc: pctText(b.accuracy) })}</p>
                </div>
                <span className="shrink-0 font-semibold text-brand-700">{fmtDur(b.studySeconds)}</span>
              </li>
            ))}
            {d.batches.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('plus.act.noStudents')}</li>}
          </ul>
        </>
      )}
    </Card>
  );
}
