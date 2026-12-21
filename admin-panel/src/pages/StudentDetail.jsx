import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Mail, MapPin, Pencil, Phone, Trophy, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import MilestoneTracker from '../components/MilestoneTracker';
import StudentActivity from '../components/activity/StudentActivity';
import { useCrumb } from '../components/layout/Breadcrumbs';
import ResourceForm from '../components/form/ResourceForm';
import { Avatar, Badge, Card, EmptyState, EnumBadge, PageLoader, StatCard } from '../components/ui';
import { fmtDate, fmtMoney, loc } from '../utils/format';
import { studentFields } from './resourcePages';
import { fmtPhone } from '../utils/phone';

const Info = ({ icon: Icon, children }) =>
  children ? (
    <li className="flex items-start gap-2.5 text-sm text-slate-600">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> <span className="min-w-0 break-words">{children}</span>
    </li>
  ) : null;

export default function StudentDetail() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [tick, setTick] = useState(0);

  const { isAdmin } = useAuth(); // fee details and the activity tab are admin-only
  const [params, setParams] = useSearchParams();
  const tab = isAdmin && params.get('tab') === 'activity' ? 'activity' : 'overview';
  useEffect(() => {
    api.get(`/students/${id}/overview`).then((r) => setData(r.data.data)).catch((e) => setError(errMsg(e)));
  }, [id, tick]);

  useCrumb(data?.student?.name); // breadcrumb: Dashboard › People › Students › <student name>

  if (error) return <EmptyState title={t('common.error')} description={error} />;
  if (!data) return <PageLoader />;
  const { student: s, fee, attempts, submissions, notes, stats } = data;
  const feePct = fee?.netAmount ? Math.min(100, Math.round((fee.paidAmount / fee.netAmount) * 100)) : 0;

  return (
    <div className="fade-in space-y-5">
      <div>
        <Link to="/students" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-brand-700">
          <ArrowLeft className="h-4 w-4" /> {t('common.back')}
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={s.name} size="h-16 w-16 text-lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold text-slate-900">{s.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span>{s.rollNo}</span>
              <span>·</span>
              <span>{s.batch?.name || '—'}</span>
              <EnumBadge value={s.status} />
            </div>
          </div>
          <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" /> {t('sd.edit')}
          </button>
        </div>
      </div>

      {isAdmin && (
        <div className="flex gap-1 border-b border-slate-200">
          {['overview', 'activity'].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setParams(k === 'activity' ? { tab: 'activity' } : {}, { replace: true })}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab === k ? 'border-brand-700 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {t(`plus.act.tab_${k}`)}
            </button>
          ))}
        </div>
      )}

      {tab === 'activity' ? (
        <StudentActivity studentId={s._id} />
      ) : (
      <>
      <div className={isAdmin ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'}>
        <StatCard icon={Trophy} tone="gold" label={t('sd.avg')} value={`${stats.avgPercent}%`} />
        <StatCard icon={BookOpen} tone="blue" label={t('sd.taken')} value={stats.attempts} />
        {isAdmin && <StatCard icon={UserRound} tone="green" label={t('fee.collected')} value={fmtMoney(fee?.paidAmount)} hint={fee ? `${t('fee.due')}: ${fmtMoney(fee.dueAmount)}` : undefined} />}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t('sd.contact')}>
          <ul className="space-y-2.5">
            <Info icon={Phone}>{s.phone && fmtPhone(s.phone)}</Info>
            <Info icon={Mail}>{s.email}</Info>
            <Info icon={MapPin}>{[s.address, s.city].filter(Boolean).join(', ')}</Info>
            <Info icon={UserRound}>{s.guardianName && `${s.guardianName} ${s.guardianPhone ? `(${fmtPhone(s.guardianPhone)})` : ''}`}</Info>
          </ul>
          <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('sd.academic')}</h3>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">{t('f.college')}</dt><dd className="text-slate-800">{s.college || '—'}</dd>
            <dt className="text-slate-500">{t('f.course')}</dt><dd className="text-slate-800">{s.course || '—'}</dd>
            <dt className="text-slate-500">{t('f.language')}</dt><dd><Badge tone="gold">{t(`enums.language.${s.language}`)}</Badge></dd>
            <dt className="text-slate-500">{t('f.joined')}</dt><dd className="text-slate-800">{fmtDate(s.createdAt)}</dd>
          </dl>
        </Card>

        {isAdmin && (
        <Card title={t('sd.fee')}>
          {fee ? (
            <>
              <div className="flex items-end justify-between">
                <p className="text-2xl font-bold text-slate-900">{fmtMoney(fee.paidAmount)}</p>
                <EnumBadge value={fee.status} />
              </div>
              <p className="text-xs text-slate-500">/ {fmtMoney(fee.netAmount)}</p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${feePct}%` }} />
              </div>
              <ul className="mt-4 divide-y divide-slate-100 text-sm">
                {fee.payments.map((p) => (
                  <li key={p._id} className="flex justify-between py-2">
                    <span className="text-slate-500">{fmtDate(p.date)} · {t(`enums.payMode.${p.mode}`)}</span>
                    <span className="font-medium text-slate-800">{fmtMoney(p.amount)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="py-6 text-center text-sm text-slate-500">{t('sd.noRecords')}</p>
          )}
        </Card>
        )}

        <Card title={t('sd.notes')} bodyClass="p-0">
          <ul className="divide-y divide-slate-100">
            {notes.map((n) => (
              <li key={n._id} className="px-4 py-3">
                <div className="mb-1 flex items-center justify-between">
                  <Badge tone="violet">{t(`enums.noteType.${n.type}`)}</Badge>
                  <span className="text-xs text-slate-400">{fmtDate(n.date)}</span>
                </div>
                <p className="text-sm text-slate-700">{n.note}</p>
                {n.mentor && <p className="mt-1 text-xs text-slate-400">— {n.mentor.name}</p>}
              </li>
            ))}
            {notes.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('sd.noRecords')}</li>}
          </ul>
        </Card>
      </div>

      <MilestoneTracker studentId={s._id} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('sd.tests')} bodyClass="p-0">
          <ul className="divide-y divide-slate-100">
            {attempts.map((a) => (
              <li key={a._id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{loc(a.test?.title, i18n.language)}</p>
                  <p className="text-xs text-slate-500">{fmtDate(a.submittedAt)} · ✓{a.correct} ✗{a.wrong}</p>
                </div>
                <span className="shrink-0 text-sm font-bold text-brand-700">{a.score}{a.test?.totalMarks ? ` / ${a.test.totalMarks}` : ''}</span>
              </li>
            ))}
            {attempts.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('sd.noRecords')}</li>}
          </ul>
        </Card>

        <Card title={t('sd.submissions')} bodyClass="p-0">
          <ul className="divide-y divide-slate-100">
            {submissions.map((x) => (
              <li key={x._id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{x.questionText}</p>
                  <p className="text-xs text-slate-500">{t(`enums.paper.${x.paper}`)} · {fmtDate(x.createdAt)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {x.marks != null && <span className="text-sm font-bold text-slate-800">{x.marks}/{x.maxMarks}</span>}
                  <EnumBadge value={x.status} />
                </div>
              </li>
            ))}
            {submissions.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{t('sd.noRecords')}</li>}
          </ul>
        </Card>
      </div>

      </>
      )}

      <ResourceForm
        open={editing}
        onClose={() => setEditing(false)}
        endpoint="/students"
        fields={studentFields}
        row={s}
        size="lg"
        title={`${t('common.edit')} · ${s.name}`}
        onSaved={() => setTick((n) => n + 1)}
      />
    </div>
  );
}
