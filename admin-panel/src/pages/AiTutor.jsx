import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, FlaskConical, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import useTree, { topicPath } from '../components/syllabus/useTree';
import Pagination from '../components/ui/Pagination';
import { Badge, Card, EnumBadge, PageHeader, PageLoader, Spinner, StatCard, Toggle } from '../components/ui';
import { cx, fmtDateTime, loc } from '../utils/format';

const TABS = ['overview', 'students', 'usage', 'try'];
const num = (n) => Number(n || 0).toLocaleString();

export default function AiTutor() {
  const { t } = useTranslation();
  const [tab, setTab] = useState('overview');
  return (
    <div className="fade-in">
      <PageHeader title={t('nav.ai')} subtitle={t('syl.ai_sub')} />
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((k) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium', tab === k ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>
            {t(`syl.ai_tab_${k}`)}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'students' && <PilotStudents />}
      {tab === 'usage' && <UsageLog />}
      {tab === 'try' && <TryIt />}
    </div>
  );
}

function Overview() {
  const { t } = useTranslation();
  const [s, setS] = useState(null);
  const [stats, setStats] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (p) => setS((x) => ({ ...x, ...p }));

  const load = useCallback(() => {
    api.get('/ai/settings').then((r) => setS(r.data.data)).catch((e) => toast.error(errMsg(e)));
    api.get('/ai/stats').then((r) => setStats(r.data.data)).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put('/ai/settings', s);
      setS((x) => ({ ...x, ...res.data.data }));
      toast.success(t('common.saved'));
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };
  if (!s) return <PageLoader />;
  const field = (key, label, extra = {}) => (
    <div>
      <label className="label">{label}</label>
      <input className="input" type={extra.type || 'number'} min={extra.min ?? 0} value={s[key] ?? ''} onChange={(e) => set({ [key]: e.target.value })} />
      {extra.hint && <p className="mt-1 text-xs text-slate-400">{extra.hint}</p>}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-200">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">{t('syl.ai_freeOnly')}</p>
          <p className="mt-0.5 text-emerald-800">{t('syl.ai_freeOnlyText')}</p>
        </div>
      </div>

      <Card title={t('syl.ai_settings')}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-3">
            <Toggle checked={!!s.enabled} onChange={(v) => set({ enabled: v })} />
            <span className="text-sm font-medium text-slate-800">{s.enabled ? t('syl.ai_on') : t('syl.ai_off')}</span>
            {!s.keyConfigured && <Badge tone="red">{t('syl.ai_keyMissing')}</Badge>}
          </div>
          <div>
            <label className="label">{t('syl.ai_mode')}</label>
            <select className="input" value={s.mode} onChange={(e) => set({ mode: e.target.value })}>
              <option value="pilot">{t('syl.ai_mode_pilot')}</option>
              <option value="all">{t('syl.ai_mode_all')}</option>
            </select>
          </div>
          <div>
            <label className="label">{t('syl.ai_provider')}</label>
            <select className="input" value={s.provider} onChange={(e) => set({ provider: e.target.value })}>
              {s.providers.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          {field('dailyLimit', t('syl.ai_dailyLimit'), { hint: t('syl.ai_perStudent') })}
          {field('monthlyLimit', t('syl.ai_monthlyLimit'), { hint: t('syl.ai_perStudent') })}
          {field('globalDailyLimit', t('syl.ai_globalLimit'), { hint: t('syl.ai_globalHint') })}
          {field('perMinute', t('syl.ai_perMinute'))}
          {field('maxOutputTokens', t('syl.ai_maxTokens'))}
          {field('maxHistory', t('syl.ai_history'))}
        </div>
        <div className="mt-4 flex justify-end">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving && <Spinner className="h-4 w-4" />} {t('common.save')}</button>
        </div>
      </Card>

      {stats && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon={Bot} label={t('syl.ai_today')} value={`${num(stats.today.requests)} / ${stats.globalDailyLimit || '∞'}`} hint={t('syl.ai_students', { count: stats.today.students })} />
            <StatCard icon={Sparkles} label={t('syl.ai_month')} value={num(stats.month.requests)} hint={`${num(stats.month.inputTokens + stats.month.outputTokens)} ${t('syl.ai_tokens')}`} />
            <StatCard icon={FlaskConical} label={t('syl.ai_errors')} value={num(stats.month.errors)} hint={stats.errorsByCode.map((e) => `${e.code}: ${e.count}`).join(' · ') || '—'} />
            <StatCard icon={Users} label={t('syl.ai_cost')} value={`$${stats.month.estimatedCostUsd.toFixed(2)}`} hint={t('syl.ai_costHint', { count: stats.pilotStudents })} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={t('syl.ai_last14')} bodyClass="p-0">
              {stats.daily.length === 0 ? <p className="p-4 text-sm text-slate-500">{t('common.noData')}</p> : (
                <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                  {stats.daily.map((d) => (
                    <tr key={d.day}><td className="px-4 py-1.5 text-slate-600">{d.day}</td><td className="text-right">{d.requests}</td><td className="text-right text-red-600">{d.errors ? `${d.errors} ✗` : ''}</td><td className="px-4 text-right text-xs text-slate-500">{num(d.tokens)} tok</td></tr>
                  ))}
                </tbody></table>
              )}
            </Card>
            <Card title={t('syl.ai_topStudents')} bodyClass="p-0">
              {stats.topStudents.length === 0 ? <p className="p-4 text-sm text-slate-500">{t('common.noData')}</p> : (
                <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                  {stats.topStudents.map((x) => <tr key={x._id}><td className="px-4 py-1.5 font-medium text-slate-800">{x.name} <span className="text-xs text-slate-500">{x.rollNo}</span></td><td className="text-right">{x.requests}</td><td className="px-4 text-right text-xs text-slate-500">{num(x.tokens)} tok</td></tr>)}
                </tbody></table>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function PilotStudents() {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [defaults, setDefaults] = useState({});
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [q, setQ] = useState('');
  const [onlyOn, setOnlyOn] = useState(false);
  const [sel, setSel] = useState(() => new Set());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = setTimeout(() => {
      api.get('/ai/students', { params: { page, limit, q: q || undefined, enabled: onlyOn ? 'true' : undefined } })
        .then((r) => { setRows(r.data.data); setMeta(r.data.meta); setDefaults(r.data.defaults); })
        .catch((e) => toast.error(errMsg(e)));
    }, 250);
    return () => clearTimeout(id);
  }, [page, limit, q, onlyOn, tick]);

  const toggle = async (r, v) => {
    setRows((rs) => rs.map((x) => (x._id === r._id ? { ...x, aiEnabled: v } : x)));
    try { await api.put(`/ai/students/${r._id}`, { aiEnabled: v }); } catch (e) { toast.error(errMsg(e)); setTick((x) => x + 1); }
  };
  const saveLimit = async (r, key, value) => {
    try { await api.put(`/ai/students/${r._id}`, { [key]: value }); toast.success(t('common.saved')); } catch (e) { toast.error(errMsg(e)); }
  };
  const bulk = async (v) => {
    try { const res = await api.post('/ai/students/bulk', { ids: [...sel], aiEnabled: v }); toast.success(res.data.message); setSel(new Set()); setTick((x) => x + 1); } catch (e) { toast.error(errMsg(e)); }
  };
  const allOnPage = useMemo(() => rows && rows.length > 0 && rows.every((r) => sel.has(r._id)), [rows, sel]);

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">{t('syl.ai_pilotHint')}</p>
      <div className="card grid gap-2 p-3 sm:grid-cols-[1fr_auto_auto_auto]">
        <input className="input" placeholder={t('common.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={onlyOn} onChange={(e) => { setOnlyOn(e.target.checked); setPage(1); }} /> {t('syl.ai_onlyOn')}</label>
        <button type="button" className="btn btn-outline" disabled={!sel.size} onClick={() => bulk(true)}>{t('syl.ai_enableSel', { count: sel.size })}</button>
        <button type="button" className="btn btn-outline" disabled={!sel.size} onClick={() => bulk(false)}>{t('syl.ai_disableSel')}</button>
      </div>
      {!rows ? <PageLoader /> : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr>
              <th className="w-10 px-3 py-2"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={!!allOnPage} onChange={() => setSel(allOnPage ? new Set() : new Set(rows.map((r) => r._id)))} /></th>
              <th>{t('syl.name')}</th><th>AI</th><th>{t('syl.ai_todayShort')}</th><th>{t('syl.ai_monthShort')}</th><th>{t('syl.ai_dailyLimit')}</th><th>{t('syl.ai_monthlyLimit')}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r._id}>
                  <td className="px-3 py-2"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={sel.has(r._id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(r._id)) n.delete(r._id); else n.add(r._id); return n; })} /></td>
                  <td className="py-2 font-medium text-slate-900">{r.name}<span className="ml-2 text-xs font-normal text-slate-500">{r.rollNo}</span></td>
                  <td><Toggle checked={r.aiEnabled} onChange={(v) => toggle(r, v)} /></td>
                  <td>{r.today}</td><td>{r.month}</td>
                  <td><input type="number" min="0" className="input h-8 w-20 py-1" placeholder={String(defaults.dailyLimit ?? '')} defaultValue={r.aiDailyLimit ?? ''} onBlur={(e) => saveLimit(r, 'aiDailyLimit', e.target.value)} /></td>
                  <td><input type="number" min="0" className="input h-8 w-20 py-1" placeholder={String(defaults.monthlyLimit ?? '')} defaultValue={r.aiMonthlyLimit ?? ''} onBlur={(e) => saveLimit(r, 'aiMonthlyLimit', e.target.value)} /></td>
                </tr>
              ))}
            </tbody></table></div>
          <Pagination meta={meta} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} limits={[20, 50, 100]} />
        </div>
      )}
    </div>
  );
}

function UsageLog() {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [onlyErr, setOnlyErr] = useState(false);
  useEffect(() => {
    api.get('/ai/usage', { params: { page, limit, ok: onlyErr ? 'false' : undefined } }).then((r) => { setRows(r.data.data); setMeta(r.data.meta); }).catch((e) => toast.error(errMsg(e)));
  }, [page, limit, onlyErr]);
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={onlyErr} onChange={(e) => { setOnlyErr(e.target.checked); setPage(1); }} /> {t('syl.ai_onlyErrors')}</label>
      {!rows ? <PageLoader /> : (
        <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">{t('syl.ai_when')}</th><th>{t('syl.ai_who')}</th><th>{t('syl.ai_kind')}</th><th>{t('syl.ai_modelShort')}</th><th>{t('syl.ai_tokens')}</th><th>ms</th><th>{t('syl.status')}</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r._id}>
                <td className="px-4 py-1.5 text-xs text-slate-500">{fmtDateTime(r.createdAt)}</td>
                <td>{r.student?.name || r.user?.name || '—'}</td><td>{r.kind}</td><td className="text-xs">{r.model}</td>
                <td>{r.inputTokens}+{r.outputTokens}</td><td>{r.ms}</td>
                <td>{r.ok ? <Badge tone="green">ok</Badge> : <Badge tone="red" className="max-w-[16rem] truncate" title={r.errorMessage}>{r.errorCode}</Badge>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">{t('common.noData')}</td></tr>}
          </tbody></table></div>
          <Pagination meta={meta} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} limits={[20, 50, 100]} />
        </div>
      )}
    </div>
  );
}

function TryIt() {
  const { t, i18n } = useTranslation();
  const tree = useTree();
  const lang = i18n.language;
  const [topic, setTopic] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [gen, setGen] = useState({ count: 5, difficulty: 'medium', language: 'en' });
  const [genBusy, setGenBusy] = useState(false);
  const [done, setDone] = useState(null);

  const options = useMemo(() => tree.topics.map((x) => ({ id: x._id, label: topicPath(tree, x._id, lang, loc) })).sort((a, b) => a.label.localeCompare(b.label)), [tree, lang]);

  const ask = async () => {
    if (!msg.trim()) return;
    setBusy(true);
    setAnswer(null);
    try {
      setAnswer((await api.post('/ai/test', { message: msg, topicId: topic || undefined })).data.data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const generate = async () => {
    setGenBusy(true);
    setDone(null);
    try {
      const res = await api.post('/ai/generate-questions', { topicId: topic, ...gen });
      setDone(res.data.data.count);
      toast.success(res.data.message);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setGenBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('syl.ai_tryTitle')}>
        <div className="space-y-3">
          <TopicSelect value={topic} onChange={setTopic} options={options} t={t} />
          <textarea className="input" rows={4} placeholder={t('syl.ai_askPlaceholder')} value={msg} onChange={(e) => setMsg(e.target.value)} />
          <button type="button" className="btn btn-primary" disabled={busy || !msg.trim()} onClick={ask}>{busy ? <Spinner className="h-4 w-4" /> : <Bot className="h-4 w-4" />} {t('syl.ai_ask')}</button>
          {answer && (
            <div className="space-y-2">
              <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                <Badge tone="gold">{t('syl.ai_generatedLabel')}</Badge>
                <p className="mt-2 whitespace-pre-line text-sm text-slate-800">{answer.answer}</p>
              </div>
              {answer.sources.length > 0 && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                  <Badge tone="green">{t('syl.ai_officialLabel')}</Badge>
                  <ul className="mt-2 space-y-1 text-sm text-slate-700">
                    {answer.sources.map((s) => <li key={s.id}>{s.type === 'topic' ? `${loc(s.name, lang)} — ${s.path}` : `${loc(s.title, lang)} (${s.materialType})`}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      <Card title={t('syl.ai_draftTitle')}>
        <p className="mb-3 text-sm text-slate-600">{t('syl.ai_draftHint')}</p>
        <div className="space-y-3">
          <TopicSelect value={topic} onChange={setTopic} options={options} t={t} />
          <div className="grid grid-cols-3 gap-3">
            <div><label className="label">{t('syl.totalQuestions')}</label><input type="number" min="1" max="10" className="input" value={gen.count} onChange={(e) => setGen({ ...gen, count: e.target.value })} /></div>
            <div><label className="label">{t('f.difficulty')}</label><select className="input" value={gen.difficulty} onChange={(e) => setGen({ ...gen, difficulty: e.target.value })}>{['easy', 'medium', 'hard'].map((d) => <option key={d} value={d}>{t(`enums.difficulty.${d}`)}</option>)}</select></div>
            <div><label className="label">{t('syl.qlanguage')}</label><select className="input" value={gen.language} onChange={(e) => setGen({ ...gen, language: e.target.value })}>{['en', 'gu', 'hi'].map((l) => <option key={l} value={l}>{t(`enums.language.${l}`)}</option>)}</select></div>
          </div>
          <button type="button" className="btn btn-primary" disabled={genBusy || !topic} onClick={generate}>{genBusy ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />} {t('syl.ai_generateDrafts')}</button>
          {done != null && <p className="text-sm text-emerald-700">{t('syl.ai_draftsDone', { count: done })} <Link to="/questions" className="font-semibold underline">{t('nav.questions')}</Link> <EnumBadge group="qstatus" value="draft" /></p>}
        </div>
      </Card>
    </div>
  );
}

function TopicSelect({ value, onChange, options, t }) {
  return (
    <div>
      <label className="label">{t('syl.topic')}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('syl.ai_noTopic')}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </div>
  );
}
