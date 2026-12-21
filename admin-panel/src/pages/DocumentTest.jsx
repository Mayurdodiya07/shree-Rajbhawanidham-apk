import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, ChartColumn, ClipboardPaste, Download, Eye, EyeOff, FileText, FileUp, Lock, Printer, Save, Send, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { Badge, Card, EnumBadge, PageHeader, PageLoader, Spinner } from '../components/ui';
import { cx, toDateTimeInput } from '../utils/format';

const LETTERS = 'ABCDEF';
const TYPES = ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'];
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.ppt,.pptx,.txt';
const GROUP_URL = { files: 'paper', keyFiles: 'key', solutionFiles: 'solution', extraFiles: 'extra' };
const LOCAL = { 'અ': 'A', 'બ': 'B', 'ક': 'C', 'ડ': 'D', 'अ': 'A', 'ब': 'B', 'क': 'C', 'ड': 'D' };

const blank = () => ({
  title: '', type: 'pyq', batch: '', durationMinutes: 60, maxAttempts: 1, allowCalculator: false, scheduledAt: '', endsAt: '', status: 'draft',
  resultMode: 'immediate', answerMode: 'after_submit', resultsReleased: false,
  release: { when: 'after_end', paperDownload: false, paperPrint: false, keyDownload: false, solutionDownload: false },
  paper: { files: [], keyFiles: [], solutionFiles: [], extraFiles: [], questionCount: 100, optionCount: 4, marks: 1, negative: 0, evaluation: 'auto', answers: [] },
});

/** "1-A, 2-D 3) C" or a plain run of letters "ADDBC..." -> answers array */
const parseKey = (text, n, opts) => {
  const out = {};
  const re = /(\d{1,3})\s*[).:\-=→]\s*\(?([A-Fa-fઅબકડअबकड])\)?/g;
  let m;
  let hits = 0;
  while ((m = re.exec(text))) {
    const idx = LETTERS.indexOf(LOCAL[m[2]] || m[2].toUpperCase());
    const q = Number(m[1]);
    if (q >= 1 && q <= n && idx < opts) {
      out[q - 1] = idx;
      hits += 1;
    }
  }
  if (!hits) {
    const run = text.replace(/[\s,]/g, '').toUpperCase();
    if (/^[A-F-]+$/.test(run)) [...run].slice(0, n).forEach((c, i) => { const idx = LETTERS.indexOf(c); if (idx >= 0 && idx < opts) { out[i] = idx; hits += 1; } });
  }
  return { out, hits };
};

/** Private files are fetched with the admin's token and shown from memory (they have no public URL) */
const fetchBlobUrl = async (testId, group, index) => {
  const r = await api.get(`/tests/${testId}/files/${GROUP_URL[group]}/${index}`, { responseType: 'blob', timeout: 120000 });
  return URL.createObjectURL(r.data);
};

function FileGroup({ testId, group, label, hint, files, onChange, locked }) {
  const { t } = useTranslation();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const list = [...(e.target.files || [])];
    e.target.value = '';
    if (!list.length) return;
    setBusy(true);
    try {
      const added = [];
      for (const f of list) {
        const body = new FormData();
        body.append('file', f);
        const r = await api.post('/uploads/private', body, { timeout: 0 });
        added.push(r.data.data);
      }
      onChange([...files, ...added]);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  const view = async (i) => {
    if (!testId) return toast(t('doc.saveFirstToView'));
    try {
      window.open(await fetchBlobUrl(testId, group, i), '_blank', 'noopener');
    } catch (e) {
      toast.error(t('doc.saveFirstToView'));
    }
  };
  const move = (i, d) => {
    const a = [...files];
    [a[i], a[i + d]] = [a[i + d], a[i]];
    onChange(a);
  };
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="mb-2 flex items-center gap-2">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        <span className="text-xs text-slate-400">{hint}</span>
        {locked ? <Lock className="ml-auto h-4 w-4 text-slate-400" /> : (
          <button type="button" className="btn btn-outline btn-sm ml-auto" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Spinner className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />} {t('doc.upload')}
          </button>
        )}
        <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={pick} />
      </div>
      {files.length === 0 ? <p className="text-xs text-slate-400">{t('doc.noFiles')}</p> : (
        <ul className="space-y-1">
          {files.map((f, i) => (
            <li key={`${f.key}-${i}`} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-brand-600" />
              <span className="min-w-0 flex-1 truncate">{i + 1}. {f.name}</span>
              <span className="text-xs text-slate-400">{f.size ? `${(f.size / 1048576).toFixed(1)} MB` : ''}</span>
              <button type="button" className="icon-btn h-7 w-7" title={t('doc.view')} onClick={() => view(i)}><Eye className="h-3.5 w-3.5" /></button>
              {!locked && (
                <>
                  <button type="button" className="icon-btn h-7 w-7" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" className="icon-btn h-7 w-7" disabled={i === files.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" className="icon-btn h-7 w-7 hover:text-red-600" onClick={() => onChange(files.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Paper preview next to the answer grid, so answers can be mapped while reading the original */
function PaperPreview({ testId, files }) {
  const { t } = useTranslation();
  const [idx, setIdx] = useState(0);
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    let made = '';
    setUrl('');
    setErr('');
    if (!testId || !files.length) return undefined;
    fetchBlobUrl(testId, 'files', Math.min(idx, files.length - 1))
      .then((u) => { made = u; if (alive) setUrl(u); })
      .catch(() => alive && setErr(t('doc.saveFirstToView')));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [testId, files, idx, t]);
  if (!files.length) return <div className="flex h-full items-center justify-center rounded-xl bg-slate-50 p-6 text-sm text-slate-400">{t('doc.uploadPaperFirst')}</div>;
  const f = files[Math.min(idx, files.length - 1)];
  const isImg = /^image\//.test(f.mime || '') || /\.(png|jpe?g|webp|gif)$/i.test(f.name || '');
  const isPdf = /pdf/.test(f.mime || '') || /\.pdf$/i.test(f.name || '');
  return (
    <div className="flex h-full flex-col">
      {files.length > 1 && (
        <div className="mb-2 flex gap-1 overflow-x-auto">
          {files.map((x, i) => <button key={x.key} type="button" onClick={() => setIdx(i)} className={cx('shrink-0 rounded-lg px-2 py-1 text-xs', i === idx ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600')}>{i + 1}</button>)}
        </div>
      )}
      <div className="min-h-[420px] flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-50">
        {err ? <p className="p-6 text-center text-sm text-slate-500">{err}</p> : !url ? <div className="flex h-full items-center justify-center p-6"><Spinner /></div> : isImg ? <img src={url} alt="" className="w-full" /> : isPdf ? <iframe title="paper" src={url} className="h-full min-h-[600px] w-full" /> : (
          <div className="p-6 text-center text-sm"><a className="text-brand-700 underline" href={url} target="_blank" rel="noreferrer">{f.name}</a><p className="mt-1 text-xs text-slate-400">{t('doc.noInlinePreview')}</p></div>
        )}
      </div>
    </div>
  );
}

export default function DocumentTest() {
  const { id } = useParams();
  const { t } = useTranslation();
  const nav = useNavigate();
  const [v, setV] = useState(blank());
  const [testId, setTestId] = useState(id || null);
  const [frozen, setFrozen] = useState(false);
  const [loading, setLoading] = useState(Boolean(id));
  const [busy, setBusy] = useState(false);
  const [batches, setBatches] = useState([]);
  const [keyText, setKeyText] = useState('');
  const set = (p) => setV((x) => ({ ...x, ...p }));
  const setP = (p) => setV((x) => ({ ...x, paper: { ...x.paper, ...p } }));

  useEffect(() => {
    api.get('/batches/options').then((r) => setBatches(r.data.data)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const d = (await api.get(`/tests/${id}`)).data.data;
      if (d.format !== 'document') return nav(`/tests/${id}/edit`, { replace: true });
      const p = { ...blank().paper, ...(d.paper || {}) };
      setV({
        ...blank(), ...d, title: d.title?.en || d.title?.gu || d.title?.hi || '', batch: d.batch?._id || d.batch || '',
        scheduledAt: toDateTimeInput(d.scheduledAt), endsAt: toDateTimeInput(d.endsAt), paper: p,
        release: { ...blank().release, ...(d.release || {}) },
      });
      setFrozen((d.items || []).length > 0);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [id, nav]);
  useEffect(() => { load(); }, [load]);

  const n = Math.max(0, Math.min(500, parseInt(v.paper.questionCount, 10) || 0));
  const opts = Math.max(2, Math.min(6, parseInt(v.paper.optionCount, 10) || 4));
  const answers = useMemo(() => Array.from({ length: n }, (_, i) => { const a = v.paper.answers?.[i]; return Number.isInteger(a) && a < opts ? a : null; }), [n, opts, v.paper.answers]);
  const filled = answers.filter((a) => a !== null).length;
  const total = Math.round(n * (Number(v.paper.marks) || 0) * 100) / 100;

  const setAnswer = (i, val) => setP({ answers: answers.map((a, j) => (j === i ? (a === val ? null : val) : a)) });
  const applyKey = () => {
    const { out, hits } = parseKey(keyText, n, opts);
    if (!hits) return toast.error(t('doc.keyNotRead'));
    setP({ answers: answers.map((a, i) => (out[i] !== undefined ? out[i] : a)) });
    toast.success(t('doc.keyApplied', { count: hits }));
  };

  const payload = () => ({
    title: { en: v.title.trim() }, type: v.type, batch: v.batch || null, format: 'document', durationMinutes: Number(v.durationMinutes) || 1, maxAttempts: Math.max(1, Number(v.maxAttempts) || 1), allowCalculator: !!v.allowCalculator,
    scheduledAt: v.scheduledAt ? new Date(v.scheduledAt).toISOString() : null, endsAt: v.endsAt ? new Date(v.endsAt).toISOString() : null,
    resultMode: v.resultMode, answerMode: v.answerMode, release: { ...v.release, when: 'after_end' }, totalMarks: total, negativeMarking: Number(v.paper.negative) || 0,
    paper: { ...v.paper, questionCount: n, optionCount: opts, marks: Number(v.paper.marks) || 0, negative: Number(v.paper.negative) || 0, answers },
  });

  const save = async ({ quiet = false } = {}) => {
    if (!v.title.trim()) { toast.error(t('doc.needTitle')); return null; }
    setBusy(true);
    try {
      let tid = testId;
      if (frozen) {
        const { paper, format, totalMarks, negativeMarking, durationMinutes, ...rest } = payload();
        await api.put(`/tests/${tid}`, { ...rest, status: v.status });
        const r = await api.put(`/tests/${tid}/document`, { answers, keyFiles: v.paper.keyFiles, solutionFiles: v.paper.solutionFiles, extraFiles: v.paper.extraFiles });
        if (!quiet) toast.success(r.data.message);
      } else {
        const r = tid ? await api.put(`/tests/${tid}`, { ...payload(), status: 'draft' }) : await api.post('/tests', { ...payload(), status: 'draft' });
        tid = r.data.data._id;
        if (!testId) { setTestId(tid); nav(`/tests/${tid}/document`, { replace: true }); }
        if (!quiet) toast.success(t('common.saved'));
      }
      return tid;
    } catch (e) {
      toast.error(errMsg(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    const tid = await save({ quiet: true });
    if (!tid) return;
    setBusy(true);
    try {
      const r = await api.post(`/tests/${tid}/publish`);
      toast.success(r.data.message);
      if (id) await load(); else nav(`/tests/${tid}/document`, { replace: true });
      setFrozen(true);
      set({ status: 'published' });
    } catch (e) {
      toast.error(errMsg(e), { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  const release = async (released) => {
    try {
      const r = await api.post(`/tests/${testId}/release`, { released });
      set({ resultsReleased: released });
      toast.success(r.data.message);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (loading) return <PageLoader />;
  const sel = (key, value, list, onChange) => (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>{list.map((x) => <option key={x} value={x}>{t(`${key}${x}`)}</option>)}</select>
  );

  return (
    <div className="fade-in">
      <PageHeader
        back={<button type="button" className="mb-1 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700" onClick={() => nav('/tests')}><ArrowLeft className="h-4 w-4" /> {t('nav.tests')}</button>}
        title={id ? v.title || t('doc.title') : t('doc.newTitle')}
        subtitle={t('doc.sub')}
        actions={
          <>
            {testId && <EnumBadge value={v.status} />}
            {frozen && testId && <button type="button" className="btn btn-outline" onClick={() => nav(`/tests/${testId}/results`)}><ChartColumn className="h-4 w-4" /> {t('tests.results')}</button>}
            <button type="button" className="btn btn-outline" onClick={() => save()} disabled={busy}><Save className="h-4 w-4" /> {frozen ? t('doc.saveChanges') : t('doc.saveDraft')}</button>
            {!frozen && <button type="button" className="btn btn-primary" onClick={publish} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} {t('doc.publish')}</button>}
          </>
        }
      />
      {frozen && <div className="mb-4 flex items-start gap-2 rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-800"><Lock className="mt-0.5 h-4 w-4 shrink-0" /> {t('doc.frozenNote')}</div>}

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="space-y-4 xl:col-span-3">
          <Card title={t('doc.settings')}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2"><label className="label">{t('doc.testName')} *</label><input className="input" value={v.title} onChange={(e) => set({ title: e.target.value })} /></div>
              <div><label className="label">{t('doc.type')}</label>{sel('enums.testType.', v.type, TYPES, (x) => set({ type: x }))}</div>
              <div><label className="label">{t('doc.batch')}</label>
                <select className="input" value={v.batch} onChange={(e) => set({ batch: e.target.value })}><option value="">{t('syl.allStudents')}</option>{batches.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</select>
              </div>
              <div><label className="label">{t('doc.questions')} *</label><input type="number" min="1" max="500" className="input" disabled={frozen} value={v.paper.questionCount} onChange={(e) => setP({ questionCount: e.target.value })} /></div>
              <div><label className="label">{t('doc.options')}</label><select className="input" disabled={frozen} value={opts} onChange={(e) => setP({ optionCount: Number(e.target.value) })}>{[4, 5, 3, 2, 6].map((x) => <option key={x} value={x}>{LETTERS.slice(0, x).split('').join(' / ')}</option>)}</select></div>
              <div><label className="label">{t('doc.marks')}</label><input type="number" min="0" step="0.25" className="input" disabled={frozen} value={v.paper.marks} onChange={(e) => setP({ marks: e.target.value })} /></div>
              <div><label className="label">{t('doc.negative')}</label><input type="number" min="0" step="0.01" className="input" disabled={frozen} value={v.paper.negative} onChange={(e) => setP({ negative: e.target.value })} /></div>
              <div><label className="label">{t('doc.duration')}</label><input type="number" min="1" className="input" disabled={frozen} value={v.durationMinutes} onChange={(e) => set({ durationMinutes: e.target.value })} /></div>
              <div><label className="label">{t('doc.attempts')}</label><input type="number" min="1" className="input" value={v.maxAttempts} onChange={(e) => set({ maxAttempts: e.target.value })} /></div>
              <label className="flex items-end gap-2 pb-2 text-sm text-slate-700" title={t('plus.calcHint')}><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={!!v.allowCalculator} onChange={(e) => set({ allowCalculator: e.target.checked })} /> {t('plus.allowCalc')}</label>
              <div className="sm:col-span-2 flex items-end"><div className="w-full rounded-xl bg-orange-50 px-3 py-2 text-sm"><span className="text-slate-500">{t('doc.totalMarks')}: </span><b className="text-slate-900">{total}</b> <span className="text-slate-400">({n} × {v.paper.marks || 0})</span></div></div>
              <div><label className="label">{t('doc.start')}</label><input type="datetime-local" className="input" value={v.scheduledAt} onChange={(e) => set({ scheduledAt: e.target.value })} /></div>
              <div><label className="label">{t('doc.end')}</label><input type="datetime-local" className="input" value={v.endsAt} onChange={(e) => set({ endsAt: e.target.value })} /></div>
              <div><label className="label">{t('doc.resultMode')}</label>{sel('doc.result_', v.resultMode, ['immediate', 'after_end', 'manual'], (x) => set({ resultMode: x }))}</div>
              <div><label className="label">{t('doc.answerMode')}</label>{sel('doc.answer_', v.answerMode, ['after_submit', 'after_end', 'never'], (x) => set({ answerMode: x }))}</div>
              {frozen && (
                <div className="sm:col-span-2"><label className="label">{t('doc.status')}</label>
                  <select className="input" value={v.status} onChange={(e) => set({ status: e.target.value })}>{['published', 'closed', 'draft'].map((x) => <option key={x} value={x}>{t(`enums.status.${x}`)}</option>)}</select>
                </div>
              )}
              {frozen && v.resultMode !== 'immediate' && (
                <div className="sm:col-span-2 flex items-end">
                  <button type="button" className={cx('btn w-full', v.resultsReleased ? 'btn-outline' : 'btn-primary')} onClick={() => release(!v.resultsReleased)}>
                    {v.resultsReleased ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {v.resultsReleased ? t('doc.holdResults') : t('doc.releaseResults')}
                  </button>
                </div>
              )}
            </div>
          </Card>

          <Card title={t('doc.dlTitle')}>
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                ['paperDownload', Download, t('doc.dlPaper')],
                ['paperPrint', Printer, t('doc.dlPrint')],
                ['keyDownload', Download, t('doc.dlKey')],
                ['solutionDownload', Download, t('doc.dlSolution')],
              ].map(([k, Icon, label]) => (
                <label key={k} className={cx('flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm', v.release[k] ? 'border-emerald-300 bg-emerald-50/60' : 'border-slate-200')}>
                  <input type="checkbox" checked={!!v.release[k]} onChange={(e) => set({ release: { ...v.release, [k]: e.target.checked } })} />
                  <Icon className="h-4 w-4 text-brand-600" />
                  <span className="flex-1 font-medium text-slate-800">{label}</span>
                  <span className={cx('text-xs font-semibold', v.release[k] ? 'text-emerald-700' : 'text-slate-400')}>{v.release[k] ? t('doc.yes') : t('doc.no')}</span>
                </label>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><label className="label">{t('doc.dlWhen')}</label><select className="input" value="after_end" disabled><option value="after_end">{t('doc.dlAfterEnd')}</option></select></div>
            </div>
            {Object.entries(v.release).some(([k, x]) => k !== 'when' && x) && !v.endsAt && (
              <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {t('doc.dlNeedsEnd')}</div>
            )}
            <p className="mt-2 text-xs text-slate-500">{t('doc.dlNote')}</p>
          </Card>

          <Card title={t('doc.files')}>
            <div className="space-y-3">
              <FileGroup testId={testId} group="files" label={t('doc.paperFiles')} hint={t('doc.paperHint')} files={v.paper.files} onChange={(files) => setP({ files })} locked={frozen} />
              <FileGroup testId={testId} group="keyFiles" label={t('doc.keyFiles')} hint={t('doc.hiddenHint')} files={v.paper.keyFiles} onChange={(keyFiles) => setP({ keyFiles })} />
              <FileGroup testId={testId} group="solutionFiles" label={t('doc.solutionFiles')} hint={t('doc.hiddenHint')} files={v.paper.solutionFiles} onChange={(solutionFiles) => setP({ solutionFiles })} />
              <FileGroup testId={testId} group="extraFiles" label={t('doc.extraFiles')} hint={t('doc.hiddenHint')} files={v.paper.extraFiles} onChange={(extraFiles) => setP({ extraFiles })} />
            </div>
            <p className="mt-2 text-xs text-slate-500">{t('doc.securityNote')}</p>
          </Card>

          <Card
            title={t('doc.answerKey')}
            action={<Badge tone={filled === n ? 'green' : 'amber'}>{t('doc.filled', { a: filled, b: n })}</Badge>}
          >
            <div className="mb-3 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" checked={v.paper.evaluation !== 'manual'} onChange={() => setP({ evaluation: 'auto' })} /> {t('doc.evalAuto')}</label>
              <label className="flex items-center gap-2"><input type="radio" checked={v.paper.evaluation === 'manual'} onChange={() => setP({ evaluation: 'manual' })} /> {t('doc.evalManual')}</label>
            </div>
            <div className="mb-3 flex gap-2">
              <input className="input" placeholder="1-A, 2-D, 3-B …  /  ADBC…" value={keyText} onChange={(e) => setKeyText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyKey()} />
              <button type="button" className="btn btn-outline shrink-0" onClick={applyKey}><ClipboardPaste className="h-4 w-4" /> {t('doc.applyKey')}</button>
              <button type="button" className="btn btn-ghost shrink-0" onClick={() => setP({ answers: [] })}>{t('doc.clear')}</button>
            </div>
            {n === 0 ? <p className="text-sm text-slate-500">{t('doc.enterCount')}</p> : (
              <div className="grid max-h-[520px] gap-x-4 gap-y-1 overflow-y-auto pr-1 sm:grid-cols-2">
                {answers.map((a, i) => (
                  <div key={i} className={cx('flex items-center gap-1 rounded-lg px-1 py-0.5', a === null && 'bg-amber-50')}>
                    <span className="w-9 shrink-0 text-right text-sm font-semibold text-slate-600">{i + 1}.</span>
                    {LETTERS.slice(0, opts).split('').map((l, k) => (
                      <button key={l} type="button" onClick={() => setAnswer(i, k)} className={cx('h-7 w-7 rounded-full border text-xs font-bold', a === k ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-slate-500 hover:border-emerald-500')}>{l}</button>
                    ))}
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-slate-500">{frozen ? t('doc.regradeNote') : t('doc.keyNote')}</p>
          </Card>
        </div>

        <div className="xl:col-span-2">
          <div className="card sticky top-4 p-3" style={{ height: 'calc(100vh - 6rem)' }}>
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700"><FileUp className="h-4 w-4 text-brand-600" /> {t('doc.preview')}</p>
            <div className="h-[calc(100%-2rem)]"><PaperPreview testId={testId} files={v.paper.files} /></div>
          </div>
        </div>
      </div>
    </div>
  );
}
