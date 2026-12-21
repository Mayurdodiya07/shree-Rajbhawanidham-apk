import { useMemo, useState } from 'react';
import { CheckCheck, Dumbbell, EyeOff, Pencil, Plus, Send, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import useList from '../hooks/useList';
import useTree from '../components/syllabus/useTree';
import ImportModal from '../components/form/ImportModal';
import { FieldRenderer, L10nInput } from '../components/form/FormFields';
import Modal, { ConfirmDialog } from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import { Badge, EmptyState, EnumBadge, PageHeader, PageLoader, Spinner } from '../components/ui';
import { cx, loc } from '../utils/format';

export const Q_TYPES = ['mcq', 'multi', 'truefalse', 'match', 'fill', 'assertion', 'statement', 'passage', 'image', 'descriptive', 'essay'];
const SINGLE = ['mcq', 'truefalse', 'assertion', 'statement', 'passage', 'image'];
const HAS_OPTIONS = [...SINGLE, 'multi'];
const MANUAL = ['descriptive', 'essay'];
const E = { en: '', gu: '', hi: '' };
const blankOptions = (n = 4) => Array.from({ length: n }, () => ({ ...E }));
const ASSERTION = [
  { en: 'Both A and R are true and R explains A' },
  { en: 'Both A and R are true but R does not explain A' },
  { en: 'A is true but R is false' },
  { en: 'A is false but R is true' },
];

const blank = () => ({
  type: 'mcq', subject: '', chapter: '', topic: '', subtopic: '', language: '', difficulty: 'medium', marks: 1, negativeMarks: 0,
  question: { ...E }, passage: { ...E }, image: '', options: blankOptions(), correctIndex: 0, correctIndexes: [], answers: '', pairs: [{ left: { ...E }, right: { ...E } }, { left: { ...E }, right: { ...E } }],
  explanation: { ...E }, source: '', pyqYear: '', tags: '', status: 'draft', isActive: true,
});

const fromRow = (r) => ({
  ...blank(), ...r,
  subject: r.subject?._id || r.subject || '', chapter: r.chapter?._id || r.chapter || '', topic: r.topic?._id || r.topic || '', subtopic: r.subtopic?._id || r.subtopic || '',
  question: { ...E, ...r.question }, passage: { ...E, ...r.passage }, explanation: { ...E, ...r.explanation },
  options: r.options?.length ? r.options.map((o) => ({ ...E, ...o })) : blankOptions(), correctIndex: r.correctIndex ?? 0, correctIndexes: r.correctIndexes || [],
  answers: (r.answers || []).join('\n'), pairs: r.pairs?.length ? r.pairs.map((p) => ({ left: { ...E, ...p.left }, right: { ...E, ...p.right } })) : blank().pairs,
  tags: (r.tags || []).join(', '), pyqYear: r.pyqYear || '', language: r.language || '',
});

const filled = (o) => Boolean(o && (o.en?.trim() || o.gu?.trim() || o.hi?.trim()));

export default function Questions() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { isAdmin } = useAuth();
  const tree = useTree();
  const list = useList('/questions', { limit: 10, filters: {} });
  const [form, setForm] = useState(null);
  const [del, setDel] = useState(null);
  const [importing, setImporting] = useState(false);

  const fSubject = list.filters.subject || '';
  const fChapter = list.filters.chapter || '';
  /** Daily Quiz / practice: questions of finished tests are used automatically; others only when opened here */
  const setPractice = async (ids, practice) => {
    try {
      const r = await api.post('/questions/practice', { ids, practice });
      toast.success(r.data.message);
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const pagePracticeIds = () => list.rows.filter((r) => SINGLE.includes(r.type || 'mcq') && (r.status || 'published') === 'published' && !r.practice).map((r) => r._id);

  const setStatus = async (row, status) => {
    try {
      await api.put(`/questions/${row._id}`, { status });
      toast.success(t('common.saved'));
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const remove = async () => {
    try {
      await api.delete(`/questions/${del._id}`);
      toast.success(t('common.deleted'));
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setDel(null);
  };

  const importConfig = {
    endpoint: '/questions',
    filename: 'questions-template.csv',
    columns: ['lang', 'question', 'option1', 'option2', 'option3', 'option4', 'correct', 'difficulty', 'explanation', 'marks', 'negative'],
    sample: [['en', 'Sample question?', 'A', 'B', 'C', 'D', '2', 'easy', 'Because…', '1', '0.25']],
    extraFields: [
      { name: 'topic', labelKey: 'syl.topic', type: 'relation', relation: { endpoint: '/topics', label: (r, l) => loc(r.name, l) } },
      { name: 'status', labelKey: 'syl.status', type: 'select', default: 'draft', optionsGroup: 'qstatus', options: ['draft', 'reviewed', 'published'] },
    ],
    mapRow: (r, d) => {
      const lg = ['en', 'gu', 'hi'].includes(r.lang) ? r.lang : 'en';
      return {
        topic: d.topic || undefined, status: d.status || 'draft', type: 'mcq', language: lg,
        question: { [lg]: r.question }, options: [r.option1, r.option2, r.option3, r.option4].filter((o) => o && o.trim()).map((o) => ({ [lg]: o.trim() })),
        correctIndex: Math.max(0, (parseInt(r.correct, 10) || 1) - 1), difficulty: ['easy', 'medium', 'hard'].includes(r.difficulty) ? r.difficulty : 'medium',
        explanation: r.explanation ? { [lg]: r.explanation } : undefined, marks: Number(r.marks) || 1, negativeMarks: Number(r.negative) || 0,
      };
    },
  };

  const answerText = (r) => {
    if (HAS_OPTIONS.includes(r.type)) {
      const idx = r.type === 'multi' ? r.correctIndexes : [r.correctIndex];
      return (idx || []).map((i) => loc(r.options?.[i], lang)).join(' · ');
    }
    if (r.type === 'fill') return (r.answers || []).join(' / ');
    if (r.type === 'match') return (r.pairs || []).map((p) => `${loc(p.left, lang)}→${loc(p.right, lang)}`).join(', ');
    return t('syl.manualMarking');
  };

  return (
    <div className="fade-in">
      <PageHeader
        title={t('nav.questions')}
        subtitle={t('syl.questionsSub')}
        actions={
          <div className="flex gap-2">
            <button type="button" className="btn btn-outline" title={t('plus.q.practicePageHint')} disabled={!pagePracticeIds().length} onClick={() => setPractice(pagePracticeIds(), true)}><Dumbbell className="h-4 w-4" /> {t('plus.q.practicePage', { n: pagePracticeIds().length })}</button>
            <button type="button" className="btn btn-outline" onClick={() => setImporting(true)}><Upload className="h-4 w-4" /> {t('common.import')}</button>
            <button type="button" className="btn btn-primary" onClick={() => setForm(blank())}><Plus className="h-4 w-4" /> {t('syl.addQuestion')}</button>
          </div>
        }
      />

      <div className="card mb-4 grid grid-cols-2 gap-2 p-3 lg:grid-cols-4">
        <input className="input col-span-2" placeholder={t('common.search')} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
        <select className="input" value={fSubject} onChange={(e) => { list.setFilter('subject', e.target.value); list.setFilter('chapter', ''); list.setFilter('topic', ''); }}>
          <option value="">{t('syl.allSubjects')}</option>
          {tree.subjects.map((s) => <option key={s._id} value={s._id}>{loc(s.name, lang)}</option>)}
        </select>
        <select className="input" value={fChapter} disabled={!fSubject} onChange={(e) => { list.setFilter('chapter', e.target.value); list.setFilter('topic', ''); }}>
          <option value="">{t('syl.allChapters')}</option>
          {(tree.chaptersBySubject[fSubject] || []).map((c) => <option key={c._id} value={c._id}>{loc(c.name, lang)}</option>)}
        </select>
        <select className="input" value={list.filters.topic || ''} disabled={!fChapter} onChange={(e) => list.setFilter('topic', e.target.value)}>
          <option value="">{t('syl.allTopics')}</option>
          {(tree.topicsByChapter[fChapter] || []).map((tp) => <option key={tp._id} value={tp._id}>{loc(tp.name, lang)}</option>)}
        </select>
        <select className="input" value={list.filters.type || ''} onChange={(e) => list.setFilter('type', e.target.value)}>
          <option value="">{t('syl.allTypes')}</option>
          {Q_TYPES.map((x) => <option key={x} value={x}>{t(`enums.qtype.${x}`)}</option>)}
        </select>
        <select className="input" value={list.filters.difficulty || ''} onChange={(e) => list.setFilter('difficulty', e.target.value)}>
          <option value="">{t('syl.allDifficulty')}</option>
          {['easy', 'medium', 'hard'].map((x) => <option key={x} value={x}>{t(`enums.difficulty.${x}`)}</option>)}
        </select>
        <select className="input" value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}>
          <option value="">{t('syl.allStatus')}</option>
          {['draft', 'reviewed', 'published'].map((x) => <option key={x} value={x}>{t(`enums.qstatus.${x}`)}</option>)}
        </select>
        <select className="input" value={list.filters.language || ''} onChange={(e) => list.setFilter('language', e.target.value)}>
          <option value="">{t('syl.allLanguages')}</option>
          {['en', 'gu', 'hi'].map((x) => <option key={x} value={x}>{t(`enums.language.${x}`)}</option>)}
        </select>
        <select className="input" value={list.filters.practice || ''} onChange={(e) => list.setFilter('practice', e.target.value)}>
          <option value="">{t('plus.q.practiceAll')}</option>
          <option value="true">{t('plus.q.practiceOn')}</option>
          <option value="false">{t('plus.q.practiceOff')}</option>
        </select>
      </div>
      <p className="mb-3 text-xs text-slate-500">{t('plus.q.practiceRule')}</p>

      {list.loading && list.rows.length === 0 ? (
        <PageLoader />
      ) : list.rows.length === 0 ? (
        <div className="card"><EmptyState title={t('common.noData')} description={t('common.noDataDesc')} /></div>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {list.rows.map((r) => (
              <li key={r._id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 font-medium text-slate-900">{loc(r.question, lang)}</p>
                  <p className="mt-0.5 truncate text-xs text-emerald-700">✓ {answerText(r)}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <Badge tone="violet">{t(`enums.qtype.${r.type || 'mcq'}`)}</Badge>
                    <EnumBadge group="difficulty" value={r.difficulty} />
                    <span>{r.marks ?? 1} {t('syl.marksShort')}{r.negativeMarks > 0 ? ` / −${r.negativeMarks}` : ''}</span>
                    {r.subject && <span>{loc(r.subject.name, lang)}</span>}
                    {r.chapter && <span>› {loc(r.chapter.name, lang)}</span>}
                    {r.topic ? <span>› {loc(r.topic.name, lang)}</span> : <span className="text-amber-600">{t('syl.noTopicLinked')}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {r.practice && <Badge tone="green">{t('plus.q.inPractice')}</Badge>}
                  <EnumBadge group="qstatus" value={r.status || 'published'} />
                  {SINGLE.includes(r.type || 'mcq') && (
                    <button type="button" className={cx('icon-btn', r.practice ? 'text-emerald-700' : 'hover:text-emerald-700')} title={r.practice ? t('plus.q.removePractice') : t('plus.q.addPractice')} onClick={() => setPractice([r._id], !r.practice)}><Dumbbell className="h-4 w-4" /></button>
                  )}
                  {r.status === 'draft' && <button type="button" className="icon-btn hover:text-brand-700" title={t('syl.markReviewed')} onClick={() => setStatus(r, 'reviewed')}><CheckCheck className="h-4 w-4" /></button>}
                  {r.status !== 'published' && <button type="button" className="icon-btn hover:text-emerald-700" title={t('syl.publish')} onClick={() => setStatus(r, 'published')}><Send className="h-4 w-4" /></button>}
                  {r.status === 'published' && <button type="button" className="icon-btn" title={t('syl.unpublish')} onClick={() => setStatus(r, 'draft')}><EyeOff className="h-4 w-4" /></button>}
                  <button type="button" className="icon-btn hover:text-brand-700" onClick={() => setForm(fromRow(r) && { ...fromRow(r), _id: r._id })}><Pencil className="h-4 w-4" /></button>
                  {isAdmin && <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" onClick={() => setDel(r)}><Trash2 className="h-4 w-4" /></button>}
                </div>
              </li>
            ))}
          </ul>
          <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} limits={[10, 20, 50]} />
        </div>
      )}

      {form && <QuestionForm initial={form} tree={tree} onClose={() => setForm(null)} onSaved={() => { setForm(null); list.reload(); tree.reload(); }} />}
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={remove} message={t('common.confirmDeleteMsg', { name: del ? loc(del.question, lang).slice(0, 60) : '' })} />
      <ImportModal key={importing ? 'o' : 'c'} open={importing} onClose={() => setImporting(false)} config={importConfig} onDone={() => { list.reload(); tree.reload(); }} />
    </div>
  );
}

function QuestionForm({ initial, tree, onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [v, setV] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = (p) => setV((x) => ({ ...x, ...p }));
  const isEdit = Boolean(initial._id);

  const topicsOfChapter = tree.topicsByChapter[v.chapter] || [];
  const subtopics = useMemo(() => (v.topic ? [...(tree.kids[v.topic] || []), ...tree.descendants(v.topic).map((id) => tree.topicById[id]).filter((x) => x && x.parent !== v.topic)] : []), [v.topic, tree]);

  const changeType = (type) => {
    const patch = { type };
    if (type === 'truefalse') { patch.options = [{ en: 'True', gu: 'સાચું', hi: 'सही' }, { en: 'False', gu: 'ખોટું', hi: 'गलत' }]; patch.correctIndex = 0; }
    else if (type === 'assertion') { patch.options = ASSERTION.map((o) => ({ ...E, ...o })); patch.correctIndex = 0; }
    else if (HAS_OPTIONS.includes(type) && (v.type === 'truefalse' || v.options.length < 2 || !HAS_OPTIONS.includes(v.type))) patch.options = blankOptions();
    set(patch);
  };

  const setOption = (i, o) => set({ options: v.options.map((x, k) => (k === i ? o : x)) });
  const toggleMulti = (i) => set({ correctIndexes: v.correctIndexes.includes(i) ? v.correctIndexes.filter((x) => x !== i) : [...v.correctIndexes, i] });
  const removeOption = (i) => {
    const options = v.options.filter((_, k) => k !== i);
    const shift = (n) => (n > i ? n - 1 : n);
    set({ options, correctIndex: Math.max(0, shift(v.correctIndex)), correctIndexes: v.correctIndexes.filter((x) => x !== i).map(shift) });
  };

  const save = async () => {
    const payload = {
      type: v.type, topic: v.topic || null, subtopic: v.subtopic || null, chapter: v.chapter || null, subject: v.subject || null, language: v.language, difficulty: v.difficulty,
      marks: Number(v.marks) || 0, negativeMarks: Number(v.negativeMarks) || 0, question: v.question, explanation: v.explanation, source: v.source,
      pyqYear: v.pyqYear ? Number(v.pyqYear) : undefined, tags: String(v.tags).split(',').map((s) => s.trim()).filter(Boolean), status: v.status, isActive: v.isActive, image: v.image || '',
      passage: v.type === 'passage' ? v.passage : undefined,
    };
    if (!filled(v.question)) return toast.error(t('common.required', { field: t('f.question') }));
    if (HAS_OPTIONS.includes(v.type)) {
      // drop empty options and keep the right answer pointing at the same text
      const keep = [];
      const map = {};
      v.options.forEach((o, i) => { if (filled(o)) { map[i] = keep.length; keep.push(o); } });
      payload.options = keep;
      if (v.type === 'multi') payload.correctIndexes = v.correctIndexes.filter((i) => map[i] !== undefined).map((i) => map[i]);
      else payload.correctIndex = map[v.correctIndex] ?? 0;
    }
    if (v.type === 'fill') payload.answers = v.answers.split('\n').map((s) => s.trim()).filter(Boolean);
    if (v.type === 'match') payload.pairs = v.pairs.filter((p) => filled(p.left) && filled(p.right));
    setSaving(true);
    try {
      if (isEdit) await api.put(`/questions/${initial._id}`, payload);
      else await api.post('/questions', payload);
      toast.success(t('common.saved'));
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const L = (field, key, extra = {}) => (
    <div className="col-span-full">
      <label className="label">{t(key)}{extra.required && <span className="ml-0.5 text-red-500">*</span>}</label>
      <L10nInput field={{ required: extra.required, multiline: extra.multiline }} value={v[field]} onChange={(x) => set({ [field]: x })} rows={extra.rows} />
    </div>
  );

  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      size="lg"
      title={`${isEdit ? t('common.edit') : t('syl.addQuestion')} · ${t('nav.questions')}`}
      footer={<><button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>{t('common.cancel')}</button><button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4" />} {t('common.save')}</button></>}
    >
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
        <div>
          <label className="label">{t('syl.questionType')}</label>
          <select className="input" value={v.type} onChange={(e) => changeType(e.target.value)}>
            {Q_TYPES.map((x) => <option key={x} value={x}>{t(`enums.qtype.${x}`)}</option>)}
          </select>
          {MANUAL.includes(v.type) && <p className="mt-1 text-xs text-amber-600">{t('syl.manualHint')}</p>}
        </div>
        <div>
          <label className="label">{t('syl.qlanguage')}</label>
          <select className="input" value={v.language} onChange={(e) => set({ language: e.target.value })}>
            <option value="">{t('syl.allLanguages')}</option>
            {['en', 'gu', 'hi'].map((x) => <option key={x} value={x}>{t(`enums.language.${x}`)}</option>)}
          </select>
        </div>

        <div>
          <label className="label">{t('syl.subject')}</label>
          <select className="input" value={v.subject} onChange={(e) => set({ subject: e.target.value, chapter: '', topic: '', subtopic: '' })}>
            <option value="">{t('common.select')}</option>
            {tree.subjects.map((s) => <option key={s._id} value={s._id}>{loc(s.name, lang)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('syl.chapter')}</label>
          <select className="input" value={v.chapter} disabled={!v.subject} onChange={(e) => set({ chapter: e.target.value, topic: '', subtopic: '' })}>
            <option value="">{t('common.select')}</option>
            {(tree.chaptersBySubject[v.subject] || []).map((c) => <option key={c._id} value={c._id}>{loc(c.name, lang)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('syl.topic')}</label>
          <select className="input" value={v.topic} disabled={!v.chapter} onChange={(e) => set({ topic: e.target.value, subtopic: '' })}>
            <option value="">{t('common.select')}</option>
            {topicsOfChapter.map((tp) => <option key={tp._id} value={tp._id}>{loc(tp.name, lang)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('syl.subtopic')} <span className="text-slate-400">({t('common.optional')})</span></label>
          <select className="input" value={v.subtopic} disabled={!subtopics.length} onChange={(e) => set({ subtopic: e.target.value })}>
            <option value="">{t('common.none')}</option>
            {subtopics.map((tp) => <option key={tp._id} value={tp._id}>{loc(tp.name, lang)}</option>)}
          </select>
        </div>

        {v.type === 'passage' && L('passage', 'syl.passage', { multiline: true, rows: 4 })}
        {L('question', 'f.question', { required: true, multiline: true, rows: 3 })}
        {['image', 'passage', 'statement', 'assertion', 'mcq', 'multi', 'match'].includes(v.type) && (
          <div className="col-span-full">
            <FieldRenderer field={{ name: 'image', labelKey: 'syl.imageOptional', type: 'file', image: true, accept: 'image/*' }} values={v} setValues={(fn) => setV((x) => (typeof fn === 'function' ? fn(x) : fn))} />
          </div>
        )}

        {HAS_OPTIONS.includes(v.type) && (
          <div className="col-span-full space-y-2.5">
            <label className="label">{t('f.options')} — {t(v.type === 'multi' ? 'syl.tickAllCorrect' : 'syl.pickCorrect')}</label>
            {v.options.map((o, i) => {
              const right = v.type === 'multi' ? v.correctIndexes.includes(i) : v.correctIndex === i;
              return (
                <div key={i} className={cx('rounded-lg border p-2.5', right ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-200')}>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                      {v.type === 'multi' ? <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={right} onChange={() => toggleMulti(i)} /> : <input type="radio" name="qcorrect" className="h-4 w-4 accent-emerald-600" checked={right} onChange={() => set({ correctIndex: i })} />}
                      {t('f.option', { n: String.fromCharCode(65 + i) })}
                    </label>
                    {v.options.length > 2 && v.type !== 'truefalse' && <button type="button" className="icon-btn h-7 w-7 hover:text-red-600" onClick={() => removeOption(i)}><Trash2 className="h-3.5 w-3.5" /></button>}
                  </div>
                  <L10nInput field={{}} value={o} onChange={(x) => setOption(i, x)} />
                </div>
              );
            })}
            {v.options.length < 6 && v.type !== 'truefalse' && <button type="button" className="btn btn-outline btn-sm" onClick={() => set({ options: [...v.options, { ...E }] })}><Plus className="h-4 w-4" /> {t('f.addOption')}</button>}
          </div>
        )}

        {v.type === 'fill' && (
          <div className="col-span-full">
            <label className="label">{t('syl.acceptedAnswers')}</label>
            <textarea className="input" rows={3} value={v.answers} onChange={(e) => set({ answers: e.target.value })} placeholder={t('syl.acceptedHint')} />
          </div>
        )}

        {v.type === 'match' && (
          <div className="col-span-full space-y-2">
            <label className="label">{t('syl.pairs')}</label>
            {v.pairs.map((p, i) => (
              <div key={i} className="grid gap-2 rounded-lg border border-slate-200 p-2.5 sm:grid-cols-2">
                <div><p className="mb-1 text-xs font-semibold text-slate-500">{t('syl.left')} {i + 1}</p><L10nInput field={{}} value={p.left} onChange={(x) => set({ pairs: v.pairs.map((q, k) => (k === i ? { ...q, left: x } : q)) })} /></div>
                <div><p className="mb-1 text-xs font-semibold text-slate-500">{t('syl.right')} {i + 1}</p><L10nInput field={{}} value={p.right} onChange={(x) => set({ pairs: v.pairs.map((q, k) => (k === i ? { ...q, right: x } : q)) })} /></div>
              </div>
            ))}
            <div className="flex gap-2">
              {v.pairs.length < 8 && <button type="button" className="btn btn-outline btn-sm" onClick={() => set({ pairs: [...v.pairs, { left: { ...E }, right: { ...E } }] })}><Plus className="h-4 w-4" /> {t('syl.addPair')}</button>}
              {v.pairs.length > 2 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ pairs: v.pairs.slice(0, -1) })}>{t('common.remove')}</button>}
            </div>
          </div>
        )}

        {L('explanation', 'syl.detailedExplanation', { multiline: true, rows: 3 })}

        <div><label className="label">{t('f.difficulty')}</label><select className="input" value={v.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>{['easy', 'medium', 'hard'].map((x) => <option key={x} value={x}>{t(`enums.difficulty.${x}`)}</option>)}</select></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">{t('syl.marks')}</label><input type="number" min="0" step="0.25" className="input" value={v.marks} onChange={(e) => set({ marks: e.target.value })} /></div>
          <div><label className="label">{t('syl.negativeMarks')}</label><input type="number" min="0" step="0.25" className="input" value={v.negativeMarks} onChange={(e) => set({ negativeMarks: e.target.value })} /></div>
        </div>
        <div><label className="label">{t('syl.reference')}</label><input className="input" value={v.source} onChange={(e) => set({ source: e.target.value })} /></div>
        <div><label className="label">{t('f.pyqYear')}</label><input type="number" className="input" value={v.pyqYear} onChange={(e) => set({ pyqYear: e.target.value })} /></div>
        <div><label className="label">{t('f.tags')}</label><input className="input" value={v.tags} onChange={(e) => set({ tags: e.target.value })} /></div>
        <div>
          <label className="label">{t('syl.status')}</label>
          <select className="input" value={v.status} onChange={(e) => set({ status: e.target.value })}>{['draft', 'reviewed', 'published'].map((x) => <option key={x} value={x}>{t(`enums.qstatus.${x}`)}</option>)}</select>
        </div>
      </div>
    </Modal>
  );
}
