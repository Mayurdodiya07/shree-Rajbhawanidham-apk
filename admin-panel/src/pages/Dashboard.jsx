import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  Award, CalendarCheck, ClipboardPen, GraduationCap, UserSearch, ArrowRight, BookOpen, CalendarDays, ChevronRight, CircleHelp, ClipboardList, FileText, IndianRupee, Images, Layers, Megaphone, PenLine, SquarePen, UserPlus, Users, Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Avatar, Badge, Card, EnumBadge, PageLoader, StatCard, EmptyState } from '../components/ui';
import { cx, fmtDate, fmtMoney, loc, timeAgo } from '../utils/format';
import { ActivityBatchCard } from './Activity';

const COLORS = { brand: '#ea6a0f', gold: '#f3e3d3', green: '#f08a24', slate: '#e2e8f0' };

/** Simple lotus drawn with strokes (lucide has no lotus) */
const Lotus = ({ className }) => (
  <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" className={className} aria-hidden="true">
    <path d="M32 8C24 20 24 36 32 46C40 36 40 20 32 8Z" />
    <path d="M32 46C20 44 12 34 14 22C24 24 31 34 32 46Z" />
    <path d="M32 46C44 44 52 34 50 22C40 24 33 34 32 46Z" />
    <path d="M32 46C16 48 6 42 4 32C14 30 26 36 32 46Z" />
    <path d="M32 46C48 48 58 42 60 32C50 30 38 36 32 46Z" />
    <path d="M18 54Q32 60 46 54" />
  </svg>
);

/** Faint temple skyline on the right edge of the welcome banner */
const TempleArt = () => {
  const tower = (cx, base, step, count, h) =>
    Array.from({ length: count }, (_, i) => {
      const w = base - i * step;
      return <rect key={`${cx}-${i}`} x={cx - w / 2} y={120 - (i + 1) * h} width={w} height={h} rx="1.5" />;
    });
  return (
    <svg viewBox="0 0 360 120" preserveAspectRatio="xMaxYMax meet" className="pointer-events-none absolute bottom-0 right-0 hidden h-full max-h-[140px] text-brand-500 opacity-[0.13] md:block" aria-hidden="true">
      <g fill="currentColor">
        {tower(110, 46, 6, 6, 10)}
        {tower(250, 46, 6, 6, 10)}
        {tower(180, 78, 9, 8, 11)}
        <path d="M180 32l7 -20h-14z" />
        <rect x="179" y="0" width="2" height="14" />
        <path d="M181 1l16 5l-16 5z" />
        <rect x="0" y="112" width="360" height="8" />
      </g>
    </svg>
  );
};

const moneyShort = (v) => (v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : v);

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const { user, isAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const [feePeriod, setFeePeriod] = useState('all');
  const [showAllActions, setShowAllActions] = useState(false);

  // Loads once, then quietly refreshes every minute so "Recent activity" really is live
  useEffect(() => {
    let loaded = false;
    const load = () =>
      api
        .get('/dashboard')
        .then((r) => {
          loaded = true;
          setData(r.data.data);
        })
        .catch((e) => {
          if (!loaded) setError(errMsg(e)); // a failed background refresh keeps showing the last data
        });
    load();
    const id = setInterval(load, 60000);
    return () => clearInterval(id);
  }, []);

  if (error) return <EmptyState title={t('common.error')} description={error} />;
  if (!data) return <PageLoader />;

  const { counts, attempts } = data;
  const att = data.attendanceToday || {};
  // fee figures are admin-only: the API sends fees = null to teachers
  const showFees = isAdmin && !!data.fees;
  const fees = data.fees || { total: 0, collected: 0, pending: 0 };
  const monthCollected = data.monthlyCollection?.length ? data.monthlyCollection[data.monthlyCollection.length - 1].amount : 0;
  const collectedShown = feePeriod === 'month' ? monthCollected : fees.collected;
  const feeSum = collectedShown + fees.pending;
  const feePct = (v) => (feeSum ? Math.round((v / feeSum) * 100) : 0);
  const feeSplit = [
    { name: t('dash.collected'), value: collectedShown, color: COLORS.green },
    { name: t('dash.pending'), value: fees.pending, color: COLORS.gold },
  ];

  const quick = [
    { to: '/students', icon: UserPlus, label: t('dash.addStudent'), sub: t('dash.addStudentSub') },
    { to: '/tests', icon: ClipboardList, label: t('dash.createTest'), sub: t('dash.createTestSub') },
    { to: '/attendance', icon: CalendarCheck, label: t('mod.dash.markAttendance'), sub: t('mod.dash.markAttendanceSub') },
    { to: '/questions', icon: CircleHelp, label: t('dash.addQuestion'), sub: t('dash.addQuestionSub') },
    { to: '/materials', icon: FileText, label: t('dash.addMaterial'), sub: t('dash.addMaterialSub') },
    { to: '/assignments?new=1', icon: ClipboardPen, label: t('mod.dash.createAssignment'), sub: t('mod.dash.createAssignmentSub') },
    { to: '/notices', icon: Megaphone, label: t('dash.postNotice'), sub: t('dash.postNoticeSub') },
    { to: '/fees', icon: Wallet, label: t('dash.recordFee'), sub: t('dash.recordFeeSub') },
    { to: '/events', icon: CalendarDays, label: t('dash.addEvent'), sub: t('dash.addEventSub') },
    { to: '/banners', icon: Images, label: t('dash.addBanner'), sub: t('dash.addBannerSub') },
  ].filter((q) => showFees || q.to !== '/fees');

  const ACT = {
    student: { icon: UserPlus, tone: 'bg-emerald-50 text-emerald-600', to: (a) => `/students?q=${encodeURIComponent(a.title || '')}` },
    attempt: { icon: ClipboardList, tone: 'bg-sky-50 text-sky-600', to: () => '/tests' },
    payment: { icon: Wallet, tone: 'bg-orange-50 text-orange-600', to: (a) => `/fees?q=${encodeURIComponent(a.title || '')}` },
    notice: { icon: Megaphone, tone: 'bg-violet-50 text-violet-600', to: () => '/notices' },
    submission: { icon: PenLine, tone: 'bg-slate-100 text-slate-600', to: () => '/evaluations' },
  };
  const actSub = (a) => {
    if (a.type === 'student') return `${a.title}${a.sub ? ` (${t('dash.rollNo')} ${a.sub})` : ''}`;
    if (a.type === 'attempt') return [loc(a.title, i18n.language), a.sub].filter(Boolean).join(' · ');
    if (a.type === 'payment') return t('dash.feeFrom', { amount: fmtMoney(a.amount), name: a.title || '' });
    if (a.type === 'notice') return loc(a.title, i18n.language);
    return [a.title, a.sub && t(`enums.paper.${a.sub}`, a.sub)].filter(Boolean).join(' · ');
  };

  return (
    <div className="fade-in space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-orange-100 border-l-4 border-l-brand-500 bg-gradient-to-r from-white via-orange-50 to-orange-100 p-5 shadow-sm">
        <TempleArt />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="inline-flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-orange-100 text-brand-500">
              <Lotus className="h-9 w-9" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('dash.welcome', { name: user?.name })}</h1>
              <p className="mt-1 text-sm text-slate-500">{t('dash.subtitle')}</p>
            </div>
          </div>
          <p className="pr-2 text-xl font-semibold text-brand-600">॥ ઉતિષ્ઠ જાગ્રત વારાન્નીબોધત ॥</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard to="/students" icon={Users} label={t('dash.totalStudents')} value={counts.totalStudents} hint={t('dash.activeStudents', { count: counts.activeStudents })} />
        {showFees && <StatCard to="/fees" icon={IndianRupee} tone="green" label={t('dash.feesCollected')} value={fmtMoney(fees.collected)} hint={`${t('dash.feesTotal')}: ${fmtMoney(fees.total)}`} />}
        {showFees && <StatCard to="/fees?status=pending" icon={Wallet} tone="amber" label={t('dash.feesPending')} value={fmtMoney(fees.pending)} />}
        <StatCard to="/evaluations?status=pending" icon={SquarePen} tone="violet" label={t('dash.pendingEval')} value={counts.pendingEvaluations} />
        <StatCard to="/batches" icon={Layers} tone="blue" label={t('dash.batches')} value={counts.batches} />
        <StatCard to="/tests" icon={FileText} tone="rose" label={t('dash.tests')} value={counts.tests} hint={t('dash.attempts', { count: attempts.total })} />
        <StatCard to="/questions" icon={CircleHelp} tone="violet" label={t('dash.questions')} value={counts.questions} />
        <StatCard to="/materials" icon={BookOpen} tone="teal" label={t('dash.materials')} value={counts.materials} />
      </div>

      {/* new modules: attendance, exams, assignments, enquiries (all live API values) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          to="/attendance?tab=today" icon={CalendarCheck} tone="green" label={t('mod.dash.todayAttendance')}
          value={att.percentage != null ? `${att.percentage}%` : t('mod.dash.notMarkedYet')}
          hint={`${t('mod.att.summary', { p: att.present || 0, a: att.absent || 0, l: att.leave || 0 })} · ${t('mod.dash.batchesMarked', { a: att.batchesMarked || 0, b: att.batches || 0 })}`}
        />
        <StatCard to="/tests" icon={GraduationCap} tone="blue" label={t('mod.dash.upcomingExams')} value={data.exams?.upcoming ?? 0} />
        <StatCard to="/assignments" icon={ClipboardPen} tone="violet" label={t('mod.dash.pendingChecks')} value={data.assignments?.pendingChecks ?? 0} hint={`${t('mod.dash.openN', { n: data.assignments?.open ?? 0 })} · ${t('mod.dash.lateN', { n: data.assignments?.late ?? 0 })}`} />
        {data.enquiries && (
          <StatCard to={data.enquiries.dueToday ? '/enquiries?due=1' : '/enquiries?status=new'} icon={UserSearch} tone="amber" label={t('mod.dash.enquiries')} value={data.enquiries.total} hint={`${t('mod.dash.newN', { n: data.enquiries.new })} · ${t('mod.dash.dueN', { n: data.enquiries.dueToday })}`} />
        )}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card
            title={t('dash.quick')}
            action={
              <button type="button" onClick={() => setShowAllActions((v) => !v)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                {showAllActions ? t('dash.showLess') : t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5" />
              </button>
            }
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(showAllActions ? quick : quick.slice(0, 4)).map((q) => (
                <Link key={q.to} to={q.to} className="group flex flex-col items-start gap-2 rounded-xl border border-orange-100 bg-white p-3.5 transition hover:border-brand-300 hover:bg-orange-50/50 hover:shadow-sm">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-brand-600 transition group-hover:bg-orange-100">
                    <q.icon className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{q.label}</span>
                    <span className="block text-xs text-slate-500">{q.sub}</span>
                  </span>
                </Link>
              ))}
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-5">
            <Card
              title={
                <span className="flex items-center gap-2">
                  {t('dash.recentActivity')}
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-600">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-500" /> {t('dash.liveUpdates')}
                  </span>
                </span>
              }
              className="lg:col-span-3"
              bodyClass="p-0"
            >
              {data.recentActivity.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500">{t('dash.noActivity')}</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.recentActivity.slice(0, 5).map((x, i) => {
                    const meta = ACT[x.type];
                    return (
                      <li key={`${x.type}-${i}`}>
                        <Link to={meta.to(x)} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-orange-50/40">
                          <span className={cx('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full', meta.tone)}>
                            <meta.icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-900">{t(`dash.act.${x.type}`)}</p>
                            <p className="truncate text-xs text-slate-500">{actSub(x)}</p>
                          </div>
                          <span className="shrink-0 text-xs text-slate-400">{timeAgo(x.at, i18n.language)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card
              title={t('dash.upcomingShort')}
              className="lg:col-span-2"
              action={
                <Link to="/events" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                  {t('dash.viewCalendar')} <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
              bodyClass="p-3"
            >
              {data.upcoming.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">{t('dash.noUpcomingItems')}</p>
              ) : (
                <ul className="space-y-2">
                  {data.upcoming.map((u, i) => {
                    const d = new Date(u.at);
                    const sub =
                      u.kind === 'test'
                        ? `${u.questions} ${t('dash.questionsShort')} • ${u.minutes >= 60 ? `${+(u.minutes / 60).toFixed(1)} ${t('dash.hours')}` : `${u.minutes} ${t('dash.minutes')}`}`
                        : [t(`enums.eventType.${u.type}`, ''), d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }), u.venue].filter(Boolean).join(' • ');
                    return (
                      <li key={`${u.kind}-${i}`}>
                        <Link to={u.kind === 'test' ? '/tests' : '/events'} className="flex items-center gap-3 rounded-xl border border-orange-100 p-2.5 transition hover:bg-orange-50/50">
                          <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg bg-orange-50 leading-tight text-brand-700">
                            <span className="text-[10px] font-bold uppercase">{d.toLocaleDateString('en-GB', { month: 'short' })}</span>
                            <span className="text-lg font-extrabold">{d.getDate()}</span>
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-900">{loc(u.title, i18n.language)}</p>
                            <p className="truncate text-xs text-slate-500">{sub}</p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
        </div>

        {showFees && (
        <Card
          title={t('dash.feeStatus')}
          action={
            <select
              value={feePeriod}
              onChange={(e) => setFeePeriod(e.target.value)}
              className="rounded-full border border-orange-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
              aria-label={t('dash.feeStatus')}
            >
              <option value="all">{t('dash.allTime')}</option>
              <option value="month">{t('dash.thisMonth')}</option>
            </select>
          }
        >
          <div className="relative h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={feeSum > 0 ? feeSplit : [{ name: '-', value: 1, color: COLORS.slate }]} dataKey="value" innerRadius={58} outerRadius={82} paddingAngle={2} stroke="none">
                  {(feeSum > 0 ? feeSplit : [{ color: COLORS.slate }]).map((sl, i) => (
                    <Cell key={i} fill={sl.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(v) => fmtMoney(v)} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-bold text-slate-900">{feePct(collectedShown)}%</span>
              <span className="text-xs text-slate-500">{t('dash.collected')}</span>
            </div>
          </div>
          <ul className="mt-2 space-y-1.5 text-sm">
            {feeSplit.map((sl) => (
              <li key={sl.name} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-600">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: sl.color }} /> {sl.name}
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-semibold text-slate-900">{fmtMoney(sl.value)}</span>
                  <span className="w-9 text-right text-xs text-slate-400">{feePct(sl.value)}%</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
        )}
      </div>

      {isAdmin && <ActivityBatchCard />}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('dash.byBatch')}>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.studentsByBatch} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} interval={0} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} />
                <Bar dataKey="count" fill={COLORS.gold} radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {showFees && (
        <Card title={t('dash.collection')}>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthlyCollection} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="gFee" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={COLORS.brand} stopOpacity={0.25} />
                    <stop offset="100%" stopColor={COLORS.brand} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={moneyShort} />
                <Tooltip formatter={(v) => [fmtMoney(v), t('dash.collected')]} contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} />
                <Area type="monotone" dataKey="amount" stroke={COLORS.brand} strokeWidth={2.5} fill="url(#gFee)" dot={{ r: 3.5, fill: COLORS.brand, stroke: COLORS.brand }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('mod.dash.batchPerf')} action={<Link to="/reports" className="text-xs font-medium text-brand-700 hover:underline">{t('common.viewAll')}</Link>}>
          {!data.batchPerformance?.length ? <p className="py-6 text-center text-sm text-slate-500">{t('mod.dash.noAttempts')}</p> : (
            <ul className="space-y-3">
              {data.batchPerformance.map((b) => (
                <li key={b.batchId}>
                  <Link to="/reports" className="block">
                    <div className="flex items-center justify-between text-sm"><span className="font-medium text-slate-800">{b.batch || '—'}</span><span className="font-semibold text-slate-900">{b.average}%</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, Math.max(0, b.average || 0))}%` }} /></div>
                    <p className="mt-0.5 text-xs text-slate-500">{t('mod.dash.attempts', { n: b.attempts })} · {b.students} {t('mod.att.students')}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('mod.dash.topStudents')} bodyClass="p-0">
          {!data.topStudents?.length ? <p className="py-6 text-center text-sm text-slate-500">{t('mod.dash.noAttempts')}</p> : (
            <ul className="divide-y divide-slate-100">
              {data.topStudents.map((st, i) => (
                <li key={st._id}>
                  <Link to={`/students/${st._id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                    <span className={cx('inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold', i === 0 ? 'bg-gold-100 text-gold-600' : 'bg-slate-100 text-slate-600')}>{i === 0 ? <Award className="h-4 w-4" /> : i + 1}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-900">{st.name}</span><span className="block text-xs text-slate-500">{st.rollNo} · {t('mod.dash.attempts', { n: st.attempts })}</span></span>
                    <span className="text-sm font-semibold text-slate-900">{st.average}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('dash.recent')} action={<Link to="/students" className="text-xs font-medium text-brand-700 hover:underline">{t('common.viewAll')}</Link>} bodyClass="p-0">
          <ul className="divide-y divide-slate-100">
            {data.recentStudents.map((s) => (
              <li key={s._id}>
                <Link to={`/students/${s._id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <Avatar name={s.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{s.name}</p>
                    <p className="truncate text-xs text-slate-500">{s.batch?.name || '—'} · {s.rollNo}</p>
                  </div>
                  <span className="text-xs text-slate-400">{fmtDate(s.createdAt)}</span>
                </Link>
              </li>
            ))}
            {data.recentStudents.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('common.noData')}</li>}
          </ul>
        </Card>

        <Card title={t('dash.notices')} action={<Link to="/notices" className="text-xs font-medium text-brand-700 hover:underline">{t('common.viewAll')}</Link>} bodyClass="p-0">
          <ul className="divide-y divide-slate-100">
            {data.recentNotices.map((n) => (
              <li key={n._id} className="flex items-start gap-3 px-4 py-3">
                <Badge tone="gold" className="mt-0.5"><Megaphone className="h-3 w-3" /></Badge>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{loc(n.title, i18n.language)}</p>
                  <p className="text-xs text-slate-500">{fmtDate(n.publishAt)}</p>
                </div>
                <EnumBadge group="priority" value={n.priority} />
              </li>
            ))}
            {data.recentNotices.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('dash.noNotices')}</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
