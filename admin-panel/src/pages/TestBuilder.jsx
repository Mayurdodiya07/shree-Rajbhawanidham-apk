import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Copy, Eye, ListChecks, Plus, Save, Send, Shuffle, Trash2, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import useTree, { topicPath } from '../components/syllabus/useTree';
import TopicPicker from '../components/syllabus/TopicPicker';
import QuestionPicker from '../components/form/QuestionPicker';
import { L10nInput } from '../components/form/FormFields';
import Modal from '../components/ui/Modal';
import { Badge, Card, EnumBadge, PageHeader, PageLoader, Spinner } from '../components/ui';
import { cx, loc, toDateTimeInput } from '../utils/format';

const E = { en: '', gu: '', hi: '' };
const MODES = ['manual', 'random', 'mixed', 'blueprint'];
const TYPES = ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'];

const blank = () => ({
  title: { ...E }, description: '', type: 'subject', batch: '', language: '', instructions: { ...E }, scheduledAt: '', endsAt: '', durationMinutes: 60, negativeMarking: 0, maxAttempts: 1,
  shuffleQuestions: false, shuffleOptions: false, allowCalculator: false, sections: [], mode: 'random', topics: [], blueprint: [], picks: [], status: 'draft', manual: [],
  count: 10, mix: { easy: 30, medium: 50, hard: 20 }, marks: 1, negative: 0,
});


export default function TestBuilder() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const nav = useNavigate();
  const tree = useTree();
  const [v, setV] = useState(blank());
  const [loading, setLoading] = useState(Boolean(id));
  const [batches, setBatches] = useState([]);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [testId, setTestId] = useState(id || null);
  const set = (p) => setV((x) => ({ ...x, ...p }));
  const frozen = v.status !== 'draft' && Boolean(v.frozen);

  useEffect(() => {
    api.get('/batches/options').then((r) => setBatches(r.data.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const [tRes, pRes] = await Promise.all([api.get(`/tests/${id}`), api.get(`/tests/${id}/preview`)]);
        const d = tRes.data.data;
        // original-paper tests have their own page
        if (d.format === 'document') { nav(`/tests/${id}/document`, { replace: true }); return; }
        set({
          ...blank(), ...d, batch: d.batch?._id || '', language: d.language || '', title: { ...E, ...d.title }, instructions: { ...E, ...d.instructions },
          scheduledAt: toDateTimeInput(d.scheduledAt), endsAt: toDateTimeInput(d.endsAt), topics: (d.topics || []).map((x) => x._id || x), blueprint: (d.blueprint || []).map((b) => ({ scope: b.topic ? `topic:${b.topic}` : b.chapter ? `chapter:${b.chapter}` : b.subject ? `subject:${b.subject}` : '', difficulty: b.difficulty || '', count: b.count, section: b.section || 0 })),
          sections: (d.sections || []).map((s) => ({ name: { ...E, ...s.name }, durationMinutes: s.durationMinutes || 0 })),
          picks: pRes.data.data.rows.map((r) => ({ question: { _id: r.snapshot.q, question: r.snapshot.question, type: r.snapshot.type, difficulty: r.snapshot.difficulty, topic: r.snapshot.topic, subject: r.snapshot.subject }, section: r.section || 0, marks: r.marks, negative: r.negative })),
          frozen: pRes.data.data.frozen, manual: [],
        });
      } catch (e) {
        toast.error(errMsg(e));
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const scopeOptions = useMemo(() => {
    const out = [];
    tree.subjects.forEach((s) => {
      out.push({ value: `subject:${s._id}`, label: `${loc(s.name, lang)} — ${t('syl.allInSubject')}` });
      (tree.chaptersBySubject[s._id] || []).forEach((c) => {
        out.push({ value: `chapter:${c._id}`, label: `${loc(s.name, lang)} › ${loc(c.name, lang)} — ${t('syl.allInChapter')}` });
        (tree.topicsByChapter[c._id] || []).forEach((tp) => {
          const walk = (x) => { out.push({ value: `topic:${x._id}`, label: topicPath(tree, x._id, lang, loc) }); (tree.kids[x._id] || []).forEach(walk); };
          walk(tp);
        });
      });
    });
    return out;
  }, [tree, lang, t]);

  const sectionCount = Math.max(1, v.sections.length);
  const totals = useMemo(() => {
    const marks = v.picks.reduce((s, p) => s + (Number(p.marks) || 0), 0);
    const dist = { easy: 0, medium: 0, hard: 0 };
    v.picks.forEach((p) => (dist[p.question.difficulty] += 1));
    return { marks: Math.round(marks * 100) / 100, dist };
  }, [v.picks]);

  const toPayload = () => ({
    title: v.title, description: v.description, type: v.type, batch: v.batch || null, language: v.language, instructions: v.instructions,
    scheduledAt: v.scheduledAt ? new Date(v.scheduledAt).toISOString() : null, endsAt: v.endsAt ? new Date(v.endsAt).toISOString() : null,
    durationMinutes: Number(v.durationMinutes) || 60, negativeMarking: Number(v.negativeMarking) || 0, maxAttempts: Number(v.maxAttempts) || 1,
    shuffleQuestions: v.shuffleQuestions, shuffleOptions: v.shuffleOptions, allowCalculator: !!v.allowCalculator, mode: v.mode, topics: v.topics,
    sections: v.sections.map((s) => ({ name: s.name, durationMinutes: Number(s.durationMinutes) || 0 })),
    blueprint: v.blueprint.map((b) => { const [k, i] = String(b.scope || ':').split(':'); return { [k]: i || undefined, difficulty: b.difficulty || undefined, count: Number(b.count) || 0, section: Number(b.section) || 0 }; }),
    picks: v.picks.map((p) => ({ question: p.question._id, section: Math.min(Number(p.section) || 0, sectionCount - 1), marks: p.marks, negative: p.negative })),
    totalMarks: totals.marks,
  });

  const save = async ({ quiet = false } = {}) => {
    if (!['en', 'gu', 'hi'].some((k) => v.title[k]?.trim())) { toast.error(t('common.required', { field: t('f.title') })); return null; }
    setSaving(true);
    try {
      const res = testId ? await api.put(`/tests/${testId}`, toPayload()) : await api.post('/tests', toPayload());
      if (!quiet) toast.success(t('common.saved'));
      if (!testId) { setTestId(res.data.data._id); nav(`/tests/${res.data.data._id}/edit`, { replace: true }); }
      return res.data.data._id;
    } catch (e) {
      toast.error(errMsg(e));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const generate = async () => {
    setGenerating(true);
    try {
      const body = { mode: v.mode, topics: v.topics, count: Number(v.count) || 0, difficultyMix: v.mix, manual: v.manual, language: v.language, marks: v.marks, negative: v.negative, blueprint: v.blueprint.map((b) => { const [k, i] = String(b.scope || ':').split(':'); return { [k]: i || undefined, difficulty: b.difficulty || undefined, count: Number(b.count) || 0, section: Number(b.section) || 0 }; }) };
      const res = await api.post('/tests/generate', body);
      const picks = res.data.data.picks.map((p) => ({ question: { ...p.question, topic: p.question.topic, subject: p.question.subject }, section: p.section, marks: p.marks, negative: p.negative }));
      set({ picks });
      const sh = res.data.data.shortages;
      if (sh.length) toast(t('syl.shortage', { found: picks.length }), { icon: '⚠️', duration: 6000 });
      else toast.success(t('syl.generated', { count: picks.length }));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setGenerating(false);
    }
  };

  const move = (i, d) => {
    const a = [...v.picks];
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    set({ picks: a });
  };
  const setPick = (i, p) => set({ picks: v.picks.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const applyAll = (key, value) => set({ picks: v.picks.map((x) => ({ ...x, [key]: value })) });

  const openPreview = async () => {
    const tid = await save({ quiet: true });
    if (!tid) return;
    try {
      const res = await api.get(`/tests/${tid}/preview`);
      setPreview(res.data.data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const publish = async () => {
    if (!v.picks.length) return toast.error(t('syl.addQuestionsFirst'));
    const tid = await save({ quiet: true });
    if (!tid) return;
    try {
      await api.post(`/tests/${tid}/publish`, {});
      toast.success(t('syl.publishedOk'));
      nav('/tests');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const duplicate = async () => {
    try {
      const res = await api.post(`/tests/${testId}/duplicate`, {});
      toast.success(t('syl.duplicated'));
      nav(`/tests/${res.data.data._id}/edit`);
      window.location.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (loading) return <PageLoader />;
  const ro = frozen;

  return (
    <div className="fade-in space-y-5 pb-24">
      <PageHeader
        back
        title={testId ? t('syl.editTest') : t('syl.newTest')}
        subtitle={ro ? t('syl.frozenHint') : t('syl.builderSub')}
        actions={v.status !== 'draft' ? <EnumBadge value={v.status} /> : null}
      />

      <Card title={t('syl.testDetails')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="col-span-full"><label className="label">{t('f.title')} *</label><L10nInput field={{ required: true }} value={v.title} onChange={(x) => set({ title: x })} /></div>
          <div className="col-span-full"><label className="label">{t('f.description')}</label><textarea className="input" rows={2} value={v.description || ''} onChange={(e) => set({ description: e.target.value })} /></div>
          <div><label className="label">{t('f.type')}</label><select className="input" value={v.type} onChange={(e) => set({ type: e.target.value })}>{TYPES.map((x) => <option key={x} value={x}>{t(`enums.testType.${x}`)}</option>)}</select></div>
          <div><label className="label">{t('syl.assignedBatch')}</label><select className="input" value={v.batch} onChange={(e) => set({ batch: e.target.value })}><option value="">{t('syl.allStudents')}</option>{batches.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</select></div>
          <div><label className="label">{t('syl.qlanguage')}</label><select className="input" value={v.language} onChange={(e) => set({ language: e.target.value })}><option value="">{t('syl.allLanguages')}</option>{['en', 'gu', 'hi'].map((x) => <option key={x} value={x}>{t(`enums.language.${x}`)}</option>)}</select></div>
          <div><label className="label">{t('syl.maxAttempts')}</label><input type="number" min="1" max="20" className="input" value={v.maxAttempts} onChange={(e) => set({ maxAttempts: e.target.value })} /></div>
          <div><label className="label">{t('f.scheduledAt')}</label><input type="datetime-local" className="input" value={v.scheduledAt} onChange={(e) => set({ scheduledAt: e.target.value })} /></div>
          <div><label className="label">{t('f.endsAt')}</label><input type="datetime-local" className="input" value={v.endsAt} onChange={(e) => set({ endsAt: e.target.value })} /></div>
          <div><label className="label">{t('f.duration')}</label><input type="number" min="1" className="input" value={v.durationMinutes} onChange={(e) => set({ durationMinutes: e.target.value })} disabled={ro} /></div>
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={v.shuffleQuestions} onChange={(e) => set({ shuffleQuestions: e.target.checked })} disabled={ro} /> {t('syl.shuffleQuestions')}</label>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={v.shuffleOptions} onChange={(e) => set({ shuffleOptions: e.target.checked })} disabled={ro} /> {t('syl.shuffleOptions')}</label>
            <label className="flex items-center gap-2 text-sm text-slate-700" title={t('plus.calcHint')}><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={!!v.allowCalculator} onChange={(e) => set({ allowCalculator: e.target.checked })} /> {t('plus.allowCalc')}</label>
          </div>
          <div className="col-span-full"><label className="label">{t('f.instructions')}</label><L10nInput field={{ multiline: true }} rows={3} value={v.instructions} onChange={(x) => set({ instructions: x })} /></div>
        </div>
      </Card>

      <Card
        title={t('syl.sections')}
        action={!ro && <button type="button" className="btn btn-outline btn-sm" onClick={() => set({ sections: [...(v.sections.length ? v.sections : [{ name: { en: 'Section 1' }, durationMinutes: 0 }]), { name: { en: `Section ${sectionCount + 1}` }, durationMinutes: 0 }] })}><Plus className="h-4 w-4" /> {t('syl.addSection')}</button>}
      >
        {v.sections.length === 0 ? <p className="text-sm text-slate-500">{t('syl.oneSectionHint')}</p> : (
          <div className="space-y-2">
            {v.sections.map((s, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input className="input flex-1" value={s.name.en || ''} placeholder={`Section ${i + 1}`} disabled={ro} onChange={(e) => set({ sections: v.sections.map((x, k) => (k === i ? { ...x, name: { ...x.name, en: e.target.value } } : x)) })} />
                <input type="number" min="0" className="input w-40" placeholder={t('syl.sectionMinutes')} value={s.durationMinutes || ''} disabled={ro} onChange={(e) => set({ sections: v.sections.map((x, k) => (k === i ? { ...x, durationMinutes: e.target.value } : x)) })} />
                {!ro && <button type="button" className="icon-btn hover:text-red-600" onClick={() => set({ sections: v.sections.filter((_, k) => k !== i), picks: v.picks.map((p) => ({ ...p, section: Math.min(p.section, Math.max(0, v.sections.length - 2)) })) })}><Trash2 className="h-4 w-4" /></button>}
              </div>
            ))}
            <p className="text-xs text-slate-500">{t('syl.sectionTimeHint')}</p>
          </div>
        )}
      </Card>

      {!ro && (
        <Card title={t('syl.selectQuestions')}>
          <div className="mb-4 flex flex-wrap gap-2">
            {MODES.map((m) => (
              <button key={m} type="button" onClick={() => set({ mode: m })} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium', v.mode === m ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>{t(`syl.mode_${m}`)}</button>
            ))}
          </div>
          <p className="mb-4 text-sm text-slate-500">{t(`syl.mode_${v.mode}_hint`)}</p>

          <div className="space-y-4">
            {(v.mode === 'random' || v.mode === 'mixed') && (
              <>
                <div className="rounded-lg border border-dashed border-slate-300 p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <ListChecks className="h-5 w-5 text-brand-700" />
                    <span className="text-sm font-medium text-slate-800">{t('syl.topicsSelected', { count: v.topics.length })}</span>
                    <span className="text-xs text-slate-500">{v.topics.length === 0 ? t('syl.noTopicMeansAll') : ''}</span>
                    <button type="button" className="btn btn-outline btn-sm ml-auto" onClick={() => setTopicsOpen(true)}>{t('syl.chooseTopics')}</button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div><label className="label">{t('syl.totalQuestions')}</label><input type="number" min="1" className="input" value={v.count} onChange={(e) => set({ count: e.target.value })} /></div>
                  {['easy', 'medium', 'hard'].map((d) => <div key={d}><label className="label">{t(`enums.difficulty.${d}`)} %</label><input type="number" min="0" max="100" className="input" value={v.mix[d]} onChange={(e) => set({ mix: { ...v.mix, [d]: e.target.value } })} /></div>)}
                </div>
              </>
            )}

            {(v.mode === 'manual' || v.mode === 'mixed') && (
              <div className="rounded-lg border border-dashed border-slate-300 p-3">
                <QuestionPicker value={v.manual} onChange={(ids) => set({ manual: ids })} />
              </div>
            )}

            {v.mode === 'blueprint' && (
              <div className="space-y-2">
                {v.blueprint.map((b, i) => (
                  <div key={i} className="grid gap-2 rounded-lg border border-slate-200 p-2.5 sm:grid-cols-[1fr_120px_90px_110px_auto]">
                    <select className="input" value={b.scope} onChange={(e) => set({ blueprint: v.blueprint.map((x, k) => (k === i ? { ...x, scope: e.target.value } : x)) })}>
                      <option value="">{t('common.select')}</option>
                      {scopeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    <select className="input" value={b.difficulty} onChange={(e) => set({ blueprint: v.blueprint.map((x, k) => (k === i ? { ...x, difficulty: e.target.value } : x)) })}>
                      <option value="">{t('syl.anyDifficulty')}</option>
                      {['easy', 'medium', 'hard'].map((d) => <option key={d} value={d}>{t(`enums.difficulty.${d}`)}</option>)}
                    </select>
                    <input type="number" min="1" className="input" placeholder="#" value={b.count} onChange={(e) => set({ blueprint: v.blueprint.map((x, k) => (k === i ? { ...x, count: e.target.value } : x)) })} />
                    <select className="input" value={b.section} onChange={(e) => set({ blueprint: v.blueprint.map((x, k) => (k === i ? { ...x, section: Number(e.target.value) } : x)) })}>
                      {Array.from({ length: sectionCount }, (_, s) => <option key={s} value={s}>{v.sections[s]?.name?.en || `Section ${s + 1}`}</option>)}
                    </select>
                    <button type="button" className="icon-btn hover:text-red-600" onClick={() => set({ blueprint: v.blueprint.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
                <div className="flex items-center gap-3">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => set({ blueprint: [...v.blueprint, { scope: '', difficulty: '', count: 5, section: 0 }] })}><Plus className="h-4 w-4" /> {t('syl.addBlueprintRow')}</button>
                  <span className="text-sm text-slate-600">{t('syl.blueprintTotal', { count: v.blueprint.reduce((s, b) => s + (Number(b.count) || 0), 0) })}</span>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className="label">{t('syl.marksPerQuestion')}</label><input type="number" min="0" step="0.25" className="input" value={v.marks} onChange={(e) => set({ marks: e.target.value })} /></div>
              <div><label className="label">{t('syl.negativePerQuestion')}</label><input type="number" min="0" step="0.25" className="input" value={v.negative} onChange={(e) => set({ negative: e.target.value })} /></div>
              <div className="flex items-end"><button type="button" className="btn btn-primary w-full" disabled={generating} onClick={generate}>{generating ? <Spinner className="h-4 w-4" /> : <Wand2 className="h-4 w-4" />} {t(v.mode === 'manual' ? 'syl.buildFromPicked' : 'syl.generate')}</button></div>
            </div>
            <p className="text-xs text-slate-500">{t('syl.generateReplaces')}</p>
          </div>
        </Card>
      )}

      <Card
        title={`${t('syl.paper')} · ${t('syl.questionsN', { count: v.picks.length })} · ${totals.marks} ${t('syl.marksShort')}`}
        action={v.picks.length > 0 && !ro && (
          <div className="flex gap-2">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => set({ picks: [...v.picks].sort(() => Math.random() - 0.5) })}><Shuffle className="h-4 w-4" /> {t('syl.shuffleNow')}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ picks: [] })}>{t('common.clear')}</button>
          </div>
        )}
      >
        {v.picks.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">{t('syl.paperEmpty')}</p> : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
              {['easy', 'medium', 'hard'].map((d) => <span key={d}><EnumBadge group="difficulty" value={d} /> {totals.dist[d]} ({v.picks.length ? Math.round((totals.dist[d] / v.picks.length) * 100) : 0}%)</span>)}
              {!ro && (
                <span className="ml-auto flex items-center gap-2">
                  {t('syl.setAll')}:
                  <input type="number" min="0" step="0.25" className="input h-8 w-20 py-1" placeholder={t('syl.marks')} onBlur={(e) => e.target.value !== '' && applyAll('marks', Number(e.target.value))} />
                  <input type="number" min="0" step="0.25" className="input h-8 w-20 py-1" placeholder={t('syl.negativeMarks')} onBlur={(e) => e.target.value !== '' && applyAll('negative', Number(e.target.value))} />
                </span>
              )}
            </div>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {v.picks.map((p, i) => (
                <li key={`${p.question._id}-${i}`} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center">
                  <span className="w-7 shrink-0 text-sm font-semibold text-slate-400">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm text-slate-800">{loc(p.question.question, lang)}</p>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <Badge tone="violet">{t(`enums.qtype.${p.question.type || 'mcq'}`)}</Badge>
                      <EnumBadge group="difficulty" value={p.question.difficulty} />
                      {p.question.topic && <span>{loc(p.question.topic.name, lang)}</span>}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {sectionCount > 1 && (
                      <select className="input h-8 w-32 py-1 text-xs" value={p.section} disabled={ro} onChange={(e) => setPick(i, { section: Number(e.target.value) })}>
                        {Array.from({ length: sectionCount }, (_, s) => <option key={s} value={s}>{v.sections[s]?.name?.en || `Section ${s + 1}`}</option>)}
                      </select>
                    )}
                    <input type="number" min="0" step="0.25" className="input h-8 w-16 py-1 text-xs" title={t('syl.marks')} value={p.marks ?? ''} disabled={ro} onChange={(e) => setPick(i, { marks: e.target.value === '' ? '' : Number(e.target.value) })} />
                    <input type="number" min="0" step="0.25" className="input h-8 w-16 py-1 text-xs" title={t('syl.negativeMarks')} value={p.negative ?? ''} disabled={ro} onChange={(e) => setPick(i, { negative: e.target.value === '' ? '' : Number(e.target.value) })} />
                    {!ro && (
                      <>
                        <button type="button" className="icon-btn h-7 w-7" onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></button>
                        <button type="button" className="icon-btn h-7 w-7" onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></button>
                        <button type="button" className="icon-btn h-7 w-7 hover:text-red-600" onClick={() => set({ picks: v.picks.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:left-64">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-end gap-2">
          <button type="button" className="btn btn-outline" onClick={() => nav('/tests')}>{t('common.back')}</button>
          {testId && <button type="button" className="btn btn-outline" onClick={duplicate}><Copy className="h-4 w-4" /> {t('syl.duplicate')}</button>}
          <button type="button" className="btn btn-outline" disabled={saving || v.picks.length === 0} onClick={openPreview}><Eye className="h-4 w-4" /> {t('syl.preview')}</button>
          <button type="button" className="btn btn-outline" disabled={saving} onClick={() => save()}>{saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} {t('syl.saveDraft')}</button>
          {!ro && <button type="button" className="btn btn-primary" disabled={saving || v.picks.length === 0} onClick={publish}><Send className="h-4 w-4" /> {t('syl.publishTest')}</button>}
        </div>
      </div>

      <Modal open={topicsOpen} onClose={() => setTopicsOpen(false)} size="xl" title={t('syl.chooseTopics')} footer={<button type="button" className="btn btn-primary" onClick={() => setTopicsOpen(false)}>{t('common.save')} ({v.topics.length})</button>}>
        <TopicPicker tree={tree} value={v.topics} onChange={(ids) => set({ topics: ids })} />
      </Modal>
      {preview && <PreviewModal data={preview} lang={lang} onClose={() => setPreview(null)} />}
    </div>
  );
}


function PreviewModal({ data, lang, onClose }) {
  const { t } = useTranslation();
  const { test, rows, totalMarks } = data;
  const sections = test.sections?.length ? test.sections : [{ name: { en: 'Section 1' } }];
  return (
    <Modal open onClose={onClose} size="xl" title={`${t('syl.paperPreview')} · ${loc(test.title, lang)}`} subtitle={`${rows.length} ${t('syl.questionsShort')} · ${totalMarks} ${t('syl.marksShort')} · ${test.durationMinutes} min`} footer={<button type="button" className="btn btn-outline" onClick={onClose}>{t('common.close')}</button>}>
      {loc(test.instructions, lang) && <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><p className="mb-1 font-semibold">{t('f.instructions')}</p><p className="whitespace-pre-line">{loc(test.instructions, lang)}</p></div>}
      {sections.map((s, si) => {
        const list = rows.filter((r) => (r.section || 0) === si);
        if (!list.length) return null;
        return (
          <section key={si} className="mb-5">
            {sections.length > 1 && <h4 className="mb-2 border-b border-slate-200 pb-1 text-sm font-bold text-slate-700">{loc(s.name, lang)}{s.durationMinutes ? ` · ${s.durationMinutes} min` : ''}</h4>}
            <ol className="space-y-3">
              {list.map((r, n) => {
                const q = r.snapshot;
                return (
                  <li key={q.q} className="rounded-lg border border-slate-200 p-3">
                    {q.passage && loc(q.passage, lang) && <p className="mb-2 rounded bg-slate-50 p-2 text-sm italic text-slate-600">{loc(q.passage, lang)}</p>}
                    <p className="text-sm font-medium text-slate-900">{n + 1}. {loc(q.question, lang)} <span className="ml-1 text-xs font-normal text-slate-500">[{r.marks}{r.negative > 0 ? ` / −${r.negative}` : ''}]</span></p>
                    {q.options?.length > 0 && q.type !== 'fill' && q.type !== 'match' && (
                      <ul className="mt-2 space-y-1 text-sm">
                        {q.options.map((o, i) => {
                          const right = q.type === 'multi' ? q.correctIndexes?.includes(i) : q.correctIndex === i;
                          return <li key={i} className={cx('rounded px-2 py-1', right ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700')}>{String.fromCharCode(65 + i)}. {loc(o, lang)} {right && '✓'}</li>;
                        })}
                      </ul>
                    )}
                    {q.type === 'fill' && <p className="mt-2 text-sm text-emerald-800">✓ {(q.answers || []).join(' / ')}</p>}
                    {q.type === 'match' && <ul className="mt-2 text-sm text-emerald-800">{q.pairs.map((p, i) => <li key={i}>{loc(p.left, lang)} → {loc(p.right, lang)}</li>)}</ul>}
                    {loc(q.explanation, lang) && <p className="mt-2 text-xs text-slate-500">{t('syl.explanation')}: {loc(q.explanation, lang)}</p>}
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </Modal>
  );
}
