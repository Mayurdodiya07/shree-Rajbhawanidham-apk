import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, FileUp, KeyRound, Plus, Sparkles, Trash2, TriangleAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import Modal from './ui/Modal';
import { Badge, Spinner } from './ui';
import { cx, loc } from '../utils/format';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.docx,.pptx,.txt';
const LETTERS = 'ABCDEF';
const TYPES = ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'];
const MB = 1024 * 1024;

/** Textarea that grows with its text */
function AutoText({ value, onChange, className, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} rows={1} className={cx('input resize-none leading-relaxed', className)} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

function FilePick({ label, hint, icon: Icon, files, setFiles, multiple = true }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const add = (list) => setFiles((cur) => (multiple ? [...cur, ...list] : list.slice(0, 1)));
  return (
    <div>
      <p className="label">{label}</p>
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}
        className={cx('flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center transition', over ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:border-brand-300 hover:bg-orange-50/40')}
      >
        <Icon className="h-6 w-6 text-brand-600" />
        <span className="text-sm font-medium text-slate-700">{hint}</span>
        <span className="text-xs text-slate-400">PDF · JPG · PNG · WEBP · Word · PowerPoint · TXT</span>
      </div>
      <input ref={input} type="file" accept={ACCEPT} multiple={multiple} className="hidden" onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} />
      {files.length > 0 && (
        <ul className="mt-2 space-y-1">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate text-slate-700">{f.name}</span>
              <span className="shrink-0 text-xs text-slate-400">{(f.size / MB).toFixed(1)} MB</span>
              <button type="button" className="icon-btn h-6 w-6" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Turn a ready question paper into an online test:
 * 1. upload the paper (+ optional answer key / solution) -> the AI reads it into MCQs
 * 2. review / fix every question, pick the correct answers that are missing
 * 3. save -> questions go to the bank and a DRAFT test is created; the admin then schedules and publishes it.
 */
export default function ImportPaperModal({ open, onClose, defaultBatch = '' }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const nav = useNavigate();
  const [step, setStep] = useState('upload');
  const [files, setFiles] = useState([]);
  const [keyFiles, setKeyFiles] = useState([]);
  const [keyText, setKeyText] = useState('');
  const [paperLang, setPaperLang] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState(null);
  const [qs, setQs] = useState([]);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [subjects, setSubjects] = useState([]);
  const [batches, setBatches] = useState([]);
  const [form, setForm] = useState({ title: '', type: 'subject', subject: '', batch: '', durationMinutes: 30, marks: 2, negative: 0 });
  const setF = (p) => setForm((x) => ({ ...x, ...p }));

  useEffect(() => {
    if (!open) return;
    if (defaultBatch) setForm((x) => ({ ...x, batch: defaultBatch }));
    api.get('/subjects/options').then((r) => setSubjects(r.data.data)).catch(() => {});
    api.get('/batches/options').then((r) => setBatches(r.data.data)).catch(() => {});
  }, [open, defaultBatch]);

  const reset = () => {
    setStep('upload'); setFiles([]); setKeyFiles([]); setKeyText(''); setQs([]); setMeta(null); setError(''); setOnlyFlagged(false);
  };
  const close = () => {
    if (busy) return;
    if (step === 'review' && qs.length && !window.confirm(t('imp.discard'))) return;
    reset();
    onClose();
  };

  const read = async () => {
    if (!files.length && !keyFiles.length) return toast.error(t('imp.needFile'));
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      keyFiles.forEach((f) => fd.append('keyFiles', f));
      fd.append('keyText', keyText);
      fd.append('language', paperLang);
      const r = await api.post('/tests/import/parse', fd, { timeout: 600000 });
      const d = r.data.data;
      setMeta(d);
      setQs(d.questions.map((q, i) => ({ ...q, key: `${i}-${q.no}` })));
      setF({ title: d.title || files[0]?.name.replace(/\.[^.]+$/, '') || '', durationMinutes: Math.max(10, d.questions.length) });
      setStep('review');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const upd = (i, p) => setQs((cur) => cur.map((q, j) => (j === i ? { ...q, ...p, issues: (q.issues || []).filter((x) => !(p.correctIndex != null && x === 'no_answer')) } : q)));
  const setOpt = (i, k, val) => setQs((cur) => cur.map((q, j) => (j === i ? { ...q, options: q.options.map((o, m) => (m === k ? val : o)) } : q)));
  const addOpt = (i) => setQs((cur) => cur.map((q, j) => (j === i && q.options.length < 6 ? { ...q, options: [...q.options, ''] } : q)));
  const delOpt = (i, k) =>
    setQs((cur) =>
      cur.map((q, j) => {
        if (j !== i || q.options.length <= 2) return q;
        const ci = q.correctIndex == null ? null : q.correctIndex === k ? null : q.correctIndex > k ? q.correctIndex - 1 : q.correctIndex;
        return { ...q, options: q.options.filter((_, m) => m !== k), correctIndex: ci };
      })
    );
  const delQ = (i) => setQs((cur) => cur.filter((_, j) => j !== i));

  const stats = useMemo(() => {
    const missing = qs.filter((q) => q.correctIndex == null).length;
    return {
      missing,
      inferred: qs.filter((q) => q.issues?.includes('options_inferred')).length,
      odd: qs.filter((q) => q.issues?.includes('odd_text')).length,
      total: qs.length,
    };
  }, [qs]);

  const save = async () => {
    if (!form.title.trim()) return toast.error(t('imp.needTitle'));
    const firstMissing = qs.findIndex((q) => q.correctIndex == null);
    if (firstMissing >= 0) {
      toast.error(t('imp.needAnswers', { count: stats.missing }));
      document.getElementById(`imp-q-${firstMissing}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setBusy(true);
    try {
      const r = await api.post('/tests/import/save', {
        ...form,
        language: meta?.language,
        fileName: meta?.fileName,
        questions: qs.map((q) => ({ question: q.question, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation })),
      }, { timeout: 120000 });
      toast.success(r.data.message);
      reset();
      onClose();
      nav(`/tests/${r.data.data._id}/edit`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const shown = qs.map((q, i) => ({ q, i })).filter(({ q }) => !onlyFlagged || q.correctIndex == null || (q.issues || []).length);

  const footer =
    step === 'upload' ? (
      <>
        <button type="button" className="btn btn-outline" onClick={close} disabled={busy}>{t('common.cancel')}</button>
        <button type="button" className="btn btn-primary" onClick={read} disabled={busy || (!files.length && !keyFiles.length)}>
          {busy ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />} {busy ? t('imp.reading') : t('imp.read')}
        </button>
      </>
    ) : (
      <>
        <span className="mr-auto text-sm text-slate-500">{t('imp.summary', { count: stats.total })}{stats.missing > 0 && <span className="ml-2 font-semibold text-red-600">· {t('imp.missingN', { count: stats.missing })}</span>}</span>
        <button type="button" className="btn btn-outline" onClick={() => setStep('upload')} disabled={busy}>{t('imp.back')}</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !qs.length}>
          {busy ? <Spinner className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />} {t('imp.create')}
        </button>
      </>
    );

  return (
    <Modal open={open} onClose={close} size={step === 'review' ? 'xl' : 'md'} title={t('imp.title')} subtitle={step === 'upload' ? t('imp.sub') : t('imp.reviewSub')} footer={footer}>
      {step === 'upload' ? (
        <div className="space-y-4">
          <FilePick label={t('imp.paper')} hint={t('imp.paperHint')} icon={FileUp} files={files} setFiles={setFiles} />
          <FilePick label={t('imp.keyFile')} hint={t('imp.keyHint')} icon={KeyRound} files={keyFiles} setFiles={setKeyFiles} />
          <div>
            <label className="label" htmlFor="imp-key">{t('imp.keyText')}</label>
            <textarea id="imp-key" className="input" rows={2} placeholder="1-A, 2-D, 3-C, 4-B ..." value={keyText} onChange={(e) => setKeyText(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="imp-lang">{t('imp.lang')}</label>
              <select id="imp-lang" className="input" value={paperLang} onChange={(e) => setPaperLang(e.target.value)}>
                <option value="">{t('imp.auto')}</option>
                <option value="gu">ગુજરાતી</option>
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
              </select>
            </div>
          </div>
          <div className="rounded-xl bg-orange-50 px-4 py-3 text-xs leading-relaxed text-slate-600">{t('imp.how')}</div>
          {busy && <div className="flex items-center gap-2 rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-700"><Spinner className="h-4 w-4" /> {t('imp.wait')}</div>}
          {error && <div className="flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {error}</div>}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="imp-title">{t('imp.testTitle')}</label>
              <input id="imp-title" className="input" value={form.title} onChange={(e) => setF({ title: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="imp-type">{t('imp.type')}</label>
              <select id="imp-type" className="input" value={form.type} onChange={(e) => setF({ type: e.target.value })}>
                {TYPES.map((x) => <option key={x} value={x}>{t(`enums.testType.${x}`)}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="imp-subject">{t('imp.subject')}</label>
              <select id="imp-subject" className="input" value={form.subject} onChange={(e) => setF({ subject: e.target.value })}>
                <option value="">—</option>
                {subjects.map((s) => <option key={s._id} value={s._id}>{loc(s.name, lang)}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="imp-batch">{t('imp.batch')}</label>
              <select id="imp-batch" className="input" value={form.batch} onChange={(e) => setF({ batch: e.target.value })}>
                <option value="">{t('syl.allStudents')}</option>
                {batches.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="imp-dur">{t('imp.duration')}</label>
              <input id="imp-dur" type="number" min="1" className="input" value={form.durationMinutes} onChange={(e) => setF({ durationMinutes: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="imp-marks">{t('imp.marks')}</label>
              <input id="imp-marks" type="number" min="0" step="0.25" className="input" value={form.marks} onChange={(e) => setF({ marks: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="imp-neg">{t('imp.negative')}</label>
              <input id="imp-neg" type="number" min="0" step="0.01" className="input" value={form.negative} onChange={(e) => setF({ negative: e.target.value })} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="green">{t('imp.summary', { count: stats.total })}</Badge>
            {stats.missing > 0 && <Badge tone="red">{t('imp.missingN', { count: stats.missing })}</Badge>}
            {stats.inferred > 0 && <Badge tone="amber">{t('imp.inferredN', { count: stats.inferred })}</Badge>}
            {stats.odd > 0 && <Badge tone="amber">{t('imp.oddN', { count: stats.odd })}</Badge>}
            {meta?.warnings?.includes('cut') && <Badge tone="red">{t('imp.cut')}</Badge>}
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-slate-600">
              <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> {t('imp.onlyFlagged')}
            </label>
          </div>

          {shown.length === 0 && <p className="py-8 text-center text-sm text-slate-500">{t('imp.allGood')}</p>}

          {shown.map(({ q, i }) => {
            const missing = q.correctIndex == null;
            return (
              <div key={q.key} id={`imp-q-${i}`} className={cx('rounded-xl border p-4', missing ? 'border-red-300 bg-red-50/30' : 'border-slate-200')}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-brand-700 px-2 py-0.5 text-xs font-bold text-white">{t('imp.q')} {i + 1}</span>
                  {missing && <Badge tone="red">{t('imp.flag_no_answer')}</Badge>}
                  {q.issues?.includes('options_inferred') && <Badge tone="amber">{t('imp.flag_options_inferred')}</Badge>}
                  {q.issues?.includes('odd_text') && <Badge tone="amber">{t('imp.flag_odd_text')}</Badge>}
                  <button type="button" className="icon-btn ml-auto hover:bg-red-50 hover:text-red-600" title={t('common.delete')} onClick={() => delQ(i)}><Trash2 className="h-4 w-4" /></button>
                </div>
                <AutoText value={q.question} onChange={(val) => upd(i, { question: val })} className="font-medium" />
                <div className="mt-3 space-y-2">
                  {q.options.map((o, k) => (
                    <div key={k} className="flex items-center gap-2">
                      <button
                        type="button"
                        title={t('imp.markCorrect')}
                        onClick={() => upd(i, { correctIndex: k })}
                        className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold transition', q.correctIndex === k ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-slate-500 hover:border-emerald-500 hover:text-emerald-600')}
                      >
                        {LETTERS[k]}
                      </button>
                      <input className={cx('input', q.correctIndex === k && 'border-emerald-400 bg-emerald-50/50')} value={o} onChange={(e) => setOpt(i, k, e.target.value)} />
                      {q.options.length > 2 && <button type="button" className="icon-btn shrink-0" onClick={() => delOpt(i, k)}><X className="h-4 w-4" /></button>}
                    </div>
                  ))}
                  {q.options.length < 6 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => addOpt(i)}><Plus className="h-3.5 w-3.5" /> {t('imp.addOption')}</button>}
                </div>
                <div className="mt-3">
                  <p className="label">{t('imp.explanation')}</p>
                  <AutoText value={q.explanation} onChange={(val) => upd(i, { explanation: val })} className="text-sm text-slate-600" placeholder={t('imp.noExplanation')} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
