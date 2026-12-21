import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { Badge, Card, EmptyState, PageHeader, PageLoader, StatCard } from '../components/ui';
import { cx, fmtDate, loc } from '../utils/format';
import { BarChart3, Target, Users } from 'lucide-react';
import ExportMenu from '../components/ui/ExportMenu';

const Bar = ({ value }) => (
  <div className="flex items-center gap-2">
    <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100"><div className={cx('h-full rounded-full', value >= 70 ? 'bg-emerald-500' : value >= 40 ? 'bg-amber-500' : 'bg-red-500')} style={{ width: `${value}%` }} /></div>
    <span className="w-10 text-xs font-semibold text-slate-700">{value}%</span>
  </div>
);

function PerfTable({ title, rows, lang, empty }) {
  const { t } = useTranslation();
  return (
    <Card title={title} bodyClass="p-0">
      {rows.length === 0 ? <p className="p-4 text-sm text-slate-500">{empty}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">{t('syl.name')}</th><th className="px-2">✓</th><th className="px-2">✗</th><th className="px-2">–</th><th className="px-2">{t('syl.marks')}</th><th className="px-4">{t('syl.accuracy')}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {[...rows].sort((a, b) => a.accuracy - b.accuracy).map((r, i) => (
                <tr key={i}>
                  <td className="px-4 py-2 font-medium text-slate-800">{r.name ? loc(r.name, lang) : t('syl.unlinked')} {r.weak && <Badge tone="red">{t('syl.weak')}</Badge>}</td>
                  <td className="px-2 text-emerald-700">{r.correct}</td><td className="px-2 text-red-600">{r.wrong}</td><td className="px-2 text-slate-500">{r.skipped}</td>
                  <td className="px-2">{r.marks}/{r.maxMarks}</td><td className="px-4"><Bar value={r.accuracy} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function Reports() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [tab, setTab] = useState('batch');
  const [batches, setBatches] = useState([]);
  const [batch, setBatch] = useState('');
  const [data, setData] = useState(null);
  const [student, setStudent] = useState(null);
  const [testRep, setTestRep] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/batches/options').then((r) => setBatches(r.data.data)).catch(() => {});
  }, []);
  useEffect(() => {
    setData(null);
    api.get('/reports/batch', { params: batch ? { batch } : {} }).then((r) => setData(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, [batch]);

  const openStudent = async (id) => {
    setBusy(true);
    try {
      setStudent((await api.get(`/reports/student/${id}`)).data.data);
      setTab('student');
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const openTest = async (row) => {
    setBusy(true);
    try {
      setTestRep({ ...(await api.get(`/reports/test/${row._id}`)).data.data, title: row.title });
      setTab('test');
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  // print / Excel of the table the open tab is about: student-wise (batch), attempts (student), topic-wise (test)
  const perf = (rows) => ({
    headers: [t('syl.name'), '✓', '✗', '–', t('syl.marks'), `${t('syl.accuracy')} %`],
    rows: [...rows].sort((a, b) => a.accuracy - b.accuracy).map((r) => [r.name ? loc(r.name, lang) : t('syl.unlinked'), r.correct, r.wrong, r.skipped, `${r.marks}/${r.maxMarks}`, r.accuracy]),
  });
  const getExport = async () => {
    if (tab === 'student' && student) {
      return { headers: [t('f.title'), '#', t('syl.marks'), '%', t('syl.lastAttempt')], rows: student.attempts.map((a) => [a.test ? loc(a.test.title, lang) : '', a.attemptNo || 1, `${a.score}/${a.maxMarks}`, a.percent, fmtDate(a.submittedAt)]), note: student.student.name };
    }
    if (tab === 'test' && testRep) return { ...perf(testRep.byTopic), note: loc(testRep.title, lang) };
    const batchName = batches.find((b) => b._id === batch)?.name;
    return { headers: [t('syl.name'), 'Roll No', t('syl.tests'), `${t('syl.avgScore')} %`, t('syl.topicsDone'), t('syl.lastAttempt')], rows: (data?.students || []).map((s) => [s.name, s.rollNo, s.attempts, s.avgPercent, `${s.topicsDone}/${s.topicsTotal}`, s.lastAttemptAt ? fmtDate(s.lastAttemptAt) : '']), note: batchName };
  };
  const tabs = [['batch', t('syl.batchReport')], ['student', t('syl.studentReport')], ['test', t('syl.testAnalysis')]];
  return (
    <div className="fade-in">
      <PageHeader title={t('nav.reports')} subtitle={t('syl.reportsSub')} actions={<ExportMenu title={`${t('nav.reports')} · ${tabs.find((x) => x[0] === tab)[1]}`} filename={`report-${tab}`} getData={getExport} disabled={busy || (tab === 'batch' ? !data : tab === 'student' ? !student : !testRep)} />} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {tabs.map(([k, label]) => <button key={k} type="button" onClick={() => setTab(k)} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium', tab === k ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>{label}</button>)}
        {tab === 'batch' && (
          <select className="input ml-auto w-56" value={batch} onChange={(e) => setBatch(e.target.value)}>
            <option value="">{t('syl.allStudents')}</option>
            {batches.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
          </select>
        )}
      </div>
      {busy && <PageLoader />}

      {tab === 'batch' && !busy && (!data ? <PageLoader /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <StatCard icon={Users} label={t('syl.students')} value={data.summary.students} />
            <StatCard icon={Target} label={t('syl.attemptedAny')} value={data.summary.active} />
            <StatCard icon={BarChart3} label={t('syl.avgScore')} value={`${data.summary.avgPercent}%`} />
          </div>
          <Card title={t('syl.studentWise')} bodyClass="p-0">
            {data.students.length === 0 ? <EmptyState title={t('common.noData')} description=" " /> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm [&_td]:py-2 [&_td]:pr-4 [&_th]:whitespace-nowrap [&_th]:pr-4">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">{t('syl.name')}</th><th>{t('syl.tests')}</th><th>{t('syl.avgScore')}</th><th>{t('syl.topicsDone')}</th><th>{t('syl.lastAttempt')}</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.students.map((s) => (
                    <tr key={s._id} className="cursor-pointer hover:bg-slate-50" onClick={() => openStudent(s._id)}>
                      <td className="px-4 py-2 font-medium text-slate-900">{s.name}<span className="ml-2 text-xs text-slate-500">{s.rollNo}</span></td>
                      <td>{s.attempts}</td><td><Bar value={s.avgPercent} /></td><td>{s.topicsDone}/{s.topicsTotal}</td><td className="text-xs text-slate-500">{s.lastAttemptAt ? fmtDate(s.lastAttemptAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody></table></div>
            )}
          </Card>
          <Card title={t('syl.testWise')} bodyClass="p-0">
            {data.tests.length === 0 ? <p className="p-4 text-sm text-slate-500">{t('syl.noAttemptsYet')}</p> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm [&_td]:py-2 [&_td]:pr-4 [&_th]:whitespace-nowrap [&_th]:pr-4">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">{t('f.title')}</th><th>{t('syl.attempts')}</th><th>{t('syl.avgScore')}</th><th>{t('syl.best')}</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.tests.map((x) => <tr key={x._id} className="cursor-pointer hover:bg-slate-50" onClick={() => openTest(x)}><td className="px-4 py-2 font-medium text-slate-900">{loc(x.title, lang)}</td><td>{x.attempts}</td><td><Bar value={x.avgPercent} /></td><td>{x.best}%</td></tr>)}
                </tbody></table></div>
            )}
          </Card>
        </div>
      ))}

      {tab === 'student' && !busy && (!student ? <div className="card"><EmptyState title={t('syl.pickStudentHint')} description=" " /></div> : (
        <div className="space-y-4">
          <Card title={`${student.student.name} · ${student.student.batch?.name || ''}`}>
            <p className="text-sm text-slate-600">{t('syl.topicsDone')}: <b>{student.progress.done}/{student.progress.total}</b> · {t('syl.attempts')}: <b>{student.attempts.length}</b></p>
          </Card>
          {student.weakTopics.length > 0 && <Card title={t('syl.weakTopics')}><div className="flex flex-wrap gap-2">{student.weakTopics.map((w) => <Badge key={w._id} tone="red">{loc(w.name, lang)} · {w.accuracy}%</Badge>)}</div></Card>}
          <PerfTable title={t('syl.subjectWise')} rows={student.bySubject} lang={lang} empty={t('syl.noAttemptsYet')} />
          <PerfTable title={t('syl.chapterWise')} rows={student.byChapter} lang={lang} empty={t('syl.noAttemptsYet')} />
          <PerfTable title={t('syl.topicWise')} rows={student.byTopic} lang={lang} empty={t('syl.noAttemptsYet')} />
          <Card title={t('syl.attempts')} bodyClass="p-0"><div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm [&_td]:py-2 [&_td]:pr-4 [&_th]:whitespace-nowrap [&_th]:pr-4"><tbody className="divide-y divide-slate-100">
            {student.attempts.map((a) => <tr key={a._id}><td className="px-4 py-2 font-medium">{a.test ? loc(a.test.title, lang) : '—'}</td><td>#{a.attemptNo || 1}</td><td>{a.score}/{a.maxMarks}</td><td><Bar value={a.percent} /></td><td className="text-xs text-slate-500">{fmtDate(a.submittedAt)}</td></tr>)}
          </tbody></table></div></Card>
        </div>
      ))}

      {tab === 'test' && !busy && (!testRep ? <div className="card"><EmptyState title={t('syl.pickTestHint')} description=" " /></div> : (
        <div className="space-y-4">
          <Card title={`${loc(testRep.title, lang)} · ${t('syl.attempts')}: ${testRep.attempts}`}><p className="text-sm text-slate-600">{t('syl.testAnalysisHint')}</p></Card>
          <PerfTable title={t('syl.subjectWise')} rows={testRep.bySubject} lang={lang} empty={t('syl.noAttemptsYet')} />
          <PerfTable title={t('syl.chapterWise')} rows={testRep.byChapter} lang={lang} empty={t('syl.noAttemptsYet')} />
          <PerfTable title={t('syl.topicWise')} rows={testRep.byTopic} lang={lang} empty={t('syl.noAttemptsYet')} />
          <Card title={t('syl.hardestQuestions')} bodyClass="p-0"><ul className="divide-y divide-slate-100">
            {testRep.questions.slice(0, 10).map((q) => <li key={q.q} className="flex items-center gap-3 px-4 py-2 text-sm"><span className="min-w-0 flex-1 truncate">{loc(q.question, lang)}</span><Bar value={q.accuracy} /></li>)}
          </ul></Card>
        </div>
      ))}
    </div>
  );
}
