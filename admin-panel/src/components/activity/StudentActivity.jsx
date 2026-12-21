import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Flame, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api, { errMsg } from '../../api/client';
import { Badge, Card, EmptyState, Spinner } from '../ui';
import { cx, fmtDateTime, loc } from '../../utils/format';
import { addDays, fmtDur, hours, istDay, pctText, RangePicker, Tile } from './activityUi';

/**
 * Admin-only "Activity" tab of a student: study time vs target, timer sessions, subject-wise time, daily quiz /
 * practice, streaks, goal checklist and revision-plan counts. All figures come from /api/activity/students/:id.
 * Personal notes and the titles of personal plans are private and are not shown (the API never returns them).
 */
export default function StudentActivity({ studentId }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [range, setRange] = useState({ from: addDays(istDay(), -29), to: istDay() });
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setD(null);
    setError('');
    api
      .get(`/activity/students/${studentId}`, { params: range })
      .then((r) => alive && setD(r.data.data))
      .catch((e) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [studentId, range]);

  const s = d?.summary;
  const target = s?.targetMinutes || 0;
  const chartDaily = (d?.daily || []).map((x) => ({ day: x.day.slice(5), study: Math.round(x.studySeconds / 60), timer: Math.round(x.timerSeconds / 60) }));
  const chartWeekly = (d?.weekly || []).map((w) => ({ week: w.week.replace(/^\d{4}-/, ''), hours: hours(w.studySeconds), accuracy: w.accuracy }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker value={range} onChange={setRange} />
        <p className="flex items-center gap-1.5 text-xs text-slate-500"><Lock className="h-3.5 w-3.5" /> {t('plus.act.privacy')}</p>
      </div>

      {error && <EmptyState title={t('common.error')} description={error} />}
      {!d && !error && <div className="flex justify-center p-10"><Spinner /></div>}

      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <Tile label={t('plus.act.totalStudy')} value={fmtDur(s.studySeconds)} sub={t('plus.act.daysStudied', { n: s.studyDays, d: d.range.days })} tone="brand" />
            <Tile label={t('plus.act.avgPerDay')} value={fmtDur(s.avgPerDaySeconds)} sub={t('plus.act.avgStudyDay', { v: fmtDur(s.avgPerStudyDaySeconds) })} />
            <Tile label={t('plus.act.timer')} value={fmtDur(s.timerSeconds)} sub={t('plus.act.sessionsN', { n: s.timerSessions, p: s.pomodoroSessions })} />
            <Tile label={t('plus.act.target')} value={target ? fmtDur(target * 60) : '—'} sub={target ? t('plus.act.targetMet', { n: s.targetMetDays, d: d.range.days }) : t('plus.act.noTarget')} tone={target ? 'green' : 'slate'} />
            <Tile label={t('plus.act.practiceAcc')} value={pctText(s.accuracy)} sub={t('plus.act.answeredN', { a: s.answered, c: s.correct, w: s.wrong })} tone="blue" />
            <Tile label={t('plus.act.streaks')} value={<span className="flex items-center gap-1"><Flame className="h-5 w-5 text-orange-500" />{d.streaks.study.current}</span>} sub={t('plus.act.streakSub', { l: d.streaks.study.longest, q: d.streaks.dailyQuiz.current })} />
          </div>

          <Card title={t('plus.act.dailyVsTarget')}>
            {s.studySeconds === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">{t('plus.act.noStudy')}</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartDaily} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} minTickGap={12} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} unit="m" />
                    <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} formatter={(v, k) => [`${v} min`, k === 'study' ? t('plus.act.totalStudy') : t('plus.act.timer')]} />
                    {target > 0 && <ReferenceLine y={target} stroke="#059669" strokeDasharray="5 4" label={{ value: t('plus.act.target'), fill: '#059669', fontSize: 11, position: 'insideTopRight' }} />}
                    <Bar dataKey="study" fill="#ea6a0f" radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="timer" fill="#fdba74" radius={[4, 4, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <p className="mt-2 text-xs text-slate-500">{t('plus.act.studyNote')}</p>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={t('plus.act.weekly')}>
              {chartWeekly.length < 2 ? (
                <ul className="divide-y divide-slate-100 text-sm">
                  {(d.weekly || []).map((w) => (
                    <li key={w.week} className="flex justify-between py-2"><span className="text-slate-500">{w.week}</span><span className="font-semibold text-slate-800">{fmtDur(w.studySeconds)} · {t('plus.act.daysShort', { n: w.daysStudied })}</span></li>
                  ))}
                </ul>
              ) : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartWeekly} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} unit="h" />
                      <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} formatter={(v) => [`${v} h`, t('plus.act.totalStudy')]} />
                      <Line type="monotone" dataKey="hours" stroke="#ea6a0f" strokeWidth={2.5} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card title={t('plus.act.bySubject')} bodyClass="p-0">
              {(d.subjects || []).length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500">{t('plus.act.noSubjectData')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500">
                    <tr><th className="px-4 py-2">{t('plus.doubts.subject')}</th><th className="px-4 py-2">{t('plus.act.timer')}</th><th className="px-4 py-2">{t('plus.act.practice')}</th><th className="px-4 py-2">{t('plus.act.accuracy')}</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {d.subjects.map((x) => (
                      <tr key={x.key}>
                        <td className="px-4 py-2 font-medium text-slate-800">{x.name ? loc(x.name, lang) : <span className="text-slate-400">{t('plus.act.noSubject')}</span>}</td>
                        <td className="px-4 py-2">{fmtDur(x.timerSeconds)}{x.sessions ? <span className="text-xs text-slate-400"> · {x.sessions}</span> : null}</td>
                        <td className="px-4 py-2">{x.answered}</td>
                        <td className={cx('px-4 py-2 font-semibold', x.accuracy === null ? 'text-slate-400' : x.accuracy >= 60 ? 'text-emerald-700' : 'text-red-600')}>{pctText(x.accuracy)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title={t('plus.act.milestones')}>
              <p className="text-2xl font-bold text-slate-900">{d.milestones.done}<span className="text-base font-medium text-slate-400"> / {d.milestones.total}</span></p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((d.milestones.done / Math.max(1, d.milestones.total)) * 100)}%` }} /></div>
              <ul className="mt-3 space-y-1 text-sm">
                {d.milestones.groups.map((g) => (
                  <li key={g.group} className="flex justify-between"><span className="text-slate-500">{t(`plus.act.mg_${g.group}`, g.group)}</span><span className="font-medium text-slate-800">{g.done}/{g.total}</span></li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-slate-400">{t('plus.act.milestonesNote')}</p>
            </Card>
            <Card title={t('plus.act.revisions')}>
              <dl className="grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-slate-500">{t('plus.act.revTotal')}</dt><dd className="font-semibold text-slate-800">{d.revisions.total}</dd>
                <dt className="text-slate-500">{t('plus.act.revDone')}</dt><dd className="font-semibold text-emerald-700">{d.revisions.done}</dd>
                <dt className="text-slate-500">{t('plus.act.revPending')}</dt><dd className="font-semibold text-slate-800">{d.revisions.pending}</dd>
                <dt className="text-slate-500">{t('plus.act.revOverdue')}</dt><dd className={cx('font-semibold', d.revisions.overdue ? 'text-red-600' : 'text-slate-800')}>{d.revisions.overdue}</dd>
              </dl>
              <p className="mt-3 text-xs text-slate-400">{t('plus.act.revNote')}</p>
            </Card>
            <Card title={t('plus.act.dailyQuiz')}>
              <dl className="grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-slate-500">{t('plus.act.dailyDone')}</dt><dd className="font-semibold text-slate-800">{s.dailyQuizzes} / {d.range.days}</dd>
                <dt className="text-slate-500">{t('plus.act.rounds')}</dt><dd className="font-semibold text-slate-800">{s.practiceRounds}</dd>
                <dt className="text-slate-500">{t('plus.act.skipped')}</dt><dd className="font-semibold text-slate-800">{s.skipped}</dd>
                <dt className="text-slate-500">{t('plus.act.quizStreak')}</dt><dd className="font-semibold text-slate-800">{d.streaks.dailyQuiz.current} ({t('plus.act.best', { n: d.streaks.dailyQuiz.longest })})</dd>
              </dl>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={`${t('plus.act.sessions')} (${d.sessions.length})`} bodyClass="p-0">
              <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                {d.sessions.map((x) => (
                  <li key={x._id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800">{x.subject ? loc(x.subject.name, lang) : x.label || t('plus.act.noSubject')}</p>
                      <p className="text-xs text-slate-500">{fmtDateTime(x.startedAt)}{x.subject && x.label ? ` · ${x.label}` : ''}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge tone={x.mode === 'pomodoro' ? 'violet' : 'blue'}>{t(`plus.act.mode_${x.mode}`)}</Badge>
                      <span className="font-semibold text-slate-800">{fmtDur(x.seconds)}</span>
                    </div>
                  </li>
                ))}
                {d.sessions.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('plus.act.noSessions')}</li>}
              </ul>
            </Card>
            <Card title={`${t('plus.act.practiceRounds')} (${d.practice.length})`} bodyClass="p-0">
              <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                {d.practice.map((x) => (
                  <li key={x._id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800">{x.mode === 'daily' ? t('plus.act.dailyQuiz') : x.topic ? loc(x.topic.name, lang) : x.subject ? loc(x.subject.name, lang) : t('plus.act.mixed')}</p>
                      <p className="text-xs text-slate-500">{fmtDateTime(x.at)}{x.difficulty ? ` · ${x.difficulty}` : ''}</p>
                    </div>
                    <span className="shrink-0 text-xs text-slate-500"><b className="text-emerald-700">✓{x.correct}</b> <b className="text-red-600">✗{x.wrong}</b> · {x.skipped} {t('plus.act.skippedShort')} · <b className="text-slate-800">{x.correct}/{x.total}</b></span>
                  </li>
                ))}
                {d.practice.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('plus.act.noPractice')}</li>}
              </ul>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
