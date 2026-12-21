import { useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, Download, EllipsisVertical, EyeOff, FolderInput, GripVertical, Layers, ListTree, Pencil, Plus, Power, Search, Send, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import Papa from 'papaparse';
import api, { errMsg, fileUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import useTree from '../components/syllabus/useTree';
import ResourceForm from '../components/form/ResourceForm';
import Modal, { ConfirmDialog } from '../components/ui/Modal';
import { Badge, EmptyState, EnumBadge, PageHeader, PageLoader, Spinner } from '../components/ui';
import { clearOptionCache, useRelationOptions } from '../components/form/FormFields';
import { cx, downloadCsv, loc } from '../utils/format';

const f = (name, key, type = 'text', extra = {}) => ({ name, labelKey: `syl.${key || name}`, type, ...extra });
const statusOpts = { optionsGroup: 'status', options: ['draft', 'published'] };

/** Which batches see a syllabus in the app; none ticked = every batch */
function BatchChecks({ value, set }) {
  const { t } = useTranslation();
  const { rows } = useRelationOptions('/batches');
  const picked = new Set((value || []).map(String));
  const toggle = (id) => set(picked.has(id) ? [...picked].filter((x) => x !== id) : [...picked, id]);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {rows.map((b) => (
          <label key={b._id} className={cx('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm', picked.has(b._id) ? 'border-brand-400 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600')}>
            <input type="checkbox" checked={picked.has(b._id)} onChange={() => toggle(b._id)} /> {b.name}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-500">{picked.size ? t('bat.sylSome') : t('bat.sylAll')}</p>
    </div>
  );
}

const syllabusFields = [
  f('name', 'syllabusName', 'l10n', { required: true }),
  { name: 'batches', labelKey: 'bat.sylBatches', type: 'custom', default: [], span: 2, render: ({ value, set }) => <BatchChecks value={value} set={set} /> },
  f('description', 'description', 'textarea', { rows: 2 }),
  f('status', 'status', 'select', { ...statusOpts, default: 'draft', required: true }),
  f('isActive', 'enabled', 'checkbox', { default: true }),
];
const subjectFields = [
  f('name', 'subjectName', 'l10n', { required: true }),
  f('syllabus', 'syllabusName', 'relation', { relation: { endpoint: '/syllabi', label: (r, l) => loc(r.name, l) } }),
  f('image', 'icon', 'file', { image: true, accept: 'image/*' }),
  f('description', 'description', 'textarea', { rows: 2 }),
  f('status', 'status', 'select', { ...statusOpts, default: 'draft', required: true }),
  f('isActive', 'enabled', 'checkbox', { default: true }),
];
const chapterFields = [
  f('name', 'chapterName', 'l10n', { required: true }),
  f('description', 'description', 'textarea', { rows: 2 }),
  f('status', 'status', 'select', { ...statusOpts, default: 'draft', required: true }),
  f('isActive', 'enabled', 'checkbox', { default: true }),
];
const topicFields = [
  f('name', 'topicName', 'l10n', { required: true }),
  f('description', 'description', 'textarea', { rows: 2 }),
  f('difficulty', 'difficulty', 'select', { optionsGroup: 'difficulty', options: ['easy', 'medium', 'hard'], default: 'medium', required: true }),
  f('estimatedMinutes', 'estimatedMinutes', 'number', { min: 0, default: 0 }),
  f('videoUrl', 'videoLecture', 'text', { placeholder: 'https://…', span: 2 }),
  f('notes', 'referenceNotes', 'textarea', { rows: 3 }),
  f('status', 'status', 'select', { ...statusOpts, default: 'draft', required: true }),
  f('isActive', 'enabled', 'checkbox', { default: true }),
];

const IMPORT_COLUMNS = ['syllabus', 'subject', 'chapter', 'topic', 'subtopic', 'subsubtopic', 'description', 'difficulty', 'minutes', 'video', 'notes', 'subject_gu', 'subject_hi', 'chapter_gu', 'chapter_hi', 'topic_gu', 'topic_hi'];

/** Drag handle + drop target: reordering inside one list of siblings */
const useReorder = (onDone) => {
  const drag = useRef(null);
  return {
    props: (id, list) => ({
      draggable: true,
      onDragStart: (e) => {
        e.stopPropagation();
        drag.current = { id, list };
        e.dataTransfer.effectAllowed = 'move';
      },
      onDragOver: (e) => {
        if (drag.current && drag.current.list === list) e.preventDefault();
      },
      onDrop: (e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.list !== list || d.id === id) return;
        e.preventDefault();
        e.stopPropagation();
        onDone(list, d.id, id);
      },
    }),
  };
};

export default function Syllabus() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { isAdmin } = useAuth();
  const tree = useTree();
  const [q, setQ] = useState('');
  const [statusF, setStatusF] = useState('');
  const [sylF, setSylF] = useState('');
  const [openSub, setOpenSub] = useState(() => new Set());
  const [openCh, setOpenCh] = useState(() => new Set());
  const [openTop, setOpenTop] = useState(() => new Set());
  const [sel, setSel] = useState(() => new Set());
  const [form, setForm] = useState(null); // { kind, row }
  const [del, setDel] = useState(null); // { kind, row }
  const [busy, setBusy] = useState(false);
  const [moveOpen, setMoveOpen] = useState(null); // 'move' | 'copy'
  const [importOpen, setImportOpen] = useState(false);
  const [menu, setMenu] = useState(false);

  const flip = (set, fn, id) => fn((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const needle = q.trim().toLowerCase();
  const nameMatch = (o) => ['en', 'gu', 'hi'].some((l) => (o.name?.[l] || '').toLowerCase().includes(needle));
  const topicShown = (tp) => (!needle || nameMatch(tp) || (tree.kids[tp._id] || []).some(topicShown)) && (!statusF || tp.status === statusF || (tree.kids[tp._id] || []).some(topicShown));

  const reload = () => { clearOptionCache(); return tree.reload(); };

  /* ---- drag & drop ordering ---- */
  const saveOrder = async (model, ids) => {
    try {
      await api.post('/syllabus/reorder', { model, ids });
      await reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const reorder = useReorder((list, from, to) => {
    const [model, ...rest] = list.split(':');
    const sources = { subject: tree.subjects, chapter: tree.chaptersBySubject[rest[0]] || [], topic: rest[1] === 'root' ? tree.topicsByChapter[rest[0]] || [] : tree.kids[rest[1]] || [] };
    const ids = (sources[model] || []).map((x) => x._id);
    const a = ids.indexOf(from);
    const b = ids.indexOf(to);
    if (a < 0 || b < 0) return;
    ids.splice(b, 0, ids.splice(a, 1)[0]);
    saveOrder(model, ids);
  });

  /* ---- selection / bulk ---- */
  const toggleSel = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const bulk = async (action, extra = {}) => {
    setBusy(true);
    try {
      const res = await api.post('/syllabus/topics/bulk', { ids: [...sel], action, ...extra });
      toast.success(res.data.message || t('common.saved'));
      if (['delete', 'move', 'copy'].includes(action)) setSel(new Set());
      setMoveOpen(null);
      await reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const setStatus = async (model, ids, status) => {
    try {
      await api.post('/syllabus/status', { model, ids, status });
      toast.success(status === 'published' ? t('syl.publishedOk') : t('syl.draftedOk'));
      await reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const confirmDelete = async () => {
    setBusy(true);
    try {
      if (del.kind === 'topic') await api.post('/syllabus/topics/bulk', { ids: [del.row._id], action: 'delete' });
      else await api.post('/syllabus/delete', { model: del.kind, id: del.row._id });
      toast.success(t('common.deleted'));
      setDel(null);
      await reload();
    } catch (e) {
      toast.error(errMsg(e));
      setDel(null);
    } finally {
      setBusy(false);
    }
  };

  /* ---- export ---- */
  const exportCsv = () => {
    const rows = [IMPORT_COLUMNS];
    const chain = (tp) => { const out = []; let c = tp; while (c) { out.unshift(c); c = c.parent ? tree.topicById[c.parent] : null; } return out; };
    tree.topics.forEach((tp) => {
      const ch = tree.chapterById[tp.chapter];
      const sb = tree.subjectById[tp.subject];
      const syl = sb && tree.syllabi.find((x) => x._id === sb.syllabus);
      const c = chain(tp);
      rows.push([syl?.name?.en || '', sb?.name?.en || '', ch?.name?.en || '', c[0]?.name?.en || '', c[1]?.name?.en || '', c[2]?.name?.en || '', tp.description || '', tp.difficulty, tp.estimatedMinutes || '', tp.videoUrl || '', tp.notes || '', sb?.name?.gu || '', sb?.name?.hi || '', ch?.name?.gu || '', ch?.name?.hi || '', tp.name.gu || '', tp.name.hi || '']);
    });
    downloadCsv('syllabus-export.csv', rows);
  };

  /* ---- grouping subjects under their syllabus ---- */
  const groups = useMemo(() => {
    const list = tree.syllabi.filter((s) => !sylF || s._id === sylF).map((s) => ({ syllabus: s, subjects: tree.subjects.filter((x) => x.syllabus === s._id) }));
    if (!sylF) list.push({ syllabus: null, subjects: tree.subjects.filter((x) => !x.syllabus || !tree.syllabi.some((s) => s._id === x.syllabus)) });
    return list.filter((g) => g.syllabus || g.subjects.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree.syllabi, tree.subjects, sylF]);

  const rowActions = (kind, row, extra) => (
    <span className="flex shrink-0 items-center">
      {extra}
      <button type="button" className="icon-btn hover:text-brand-700" title={t('common.edit')} onClick={() => setForm({ kind, row })}>
        <Pencil className="h-4 w-4" />
      </button>
      {isAdmin && (
        <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" title={t('common.delete')} onClick={() => setDel({ kind, row })}>
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </span>
  );

  const renderTopic = (tp, depth, listKey) => {
    if (!topicShown(tp)) return null;
    const kids = tree.kids[tp._id] || [];
    const isOpen = openTop.has(tp._id) || Boolean(needle);
    return (
      <div key={tp._id}>
        <div className={cx('group flex items-center gap-2 border-t border-slate-100 py-1.5 pr-2 hover:bg-slate-50', sel.has(tp._id) && 'bg-brand-50/60')} style={{ paddingLeft: 12 + depth * 20 }} {...reorder.props(tp._id, listKey)}>
          <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300 group-hover:text-slate-500" />
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-700" checked={sel.has(tp._id)} onChange={() => toggleSel(tp._id)} />
          {kids.length > 0 ? (
            <button type="button" className="shrink-0 text-slate-400" onClick={() => flip(openTop, setOpenTop, tp._id)}>
              {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className={cx('truncate text-sm font-medium', tp.isActive === false ? 'text-slate-400 line-through' : 'text-slate-800')}>{loc(tp.name, lang)}</p>
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              <span>{t(`enums.difficulty.${tp.difficulty}`)}</span>
              {tp.estimatedMinutes > 0 && <span>{tp.estimatedMinutes} min</span>}
              <span className={tp.questions.usable ? 'text-emerald-700' : ''}>{tp.questions.usable} Q</span>
              {tp.roadmapUses > 0 && <span className="text-brand-700">{t('syl.inRoadmap', { count: tp.roadmapUses })}</span>}
              {kids.length > 0 && <span>{t('syl.subtopicsN', { count: kids.length })}</span>}
            </p>
          </div>
          <EnumBadge value={tp.status} />
          <span className="flex opacity-60 group-hover:opacity-100">
            {rowActions('topic', tp, <button type="button" className="icon-btn hover:text-brand-700" title={t('syl.addSubtopic')} onClick={() => setForm({ kind: 'topic', row: { chapter: tp.chapter, parent: tp._id } })}><Plus className="h-4 w-4" /></button>)}
          </span>
        </div>
        {isOpen && kids.map((k) => renderTopic(k, depth + 1, `topic:${tp.chapter}:${tp._id}`))}
      </div>
    );
  };

  const renderChapter = (c, subj) => {
    const roots = (tree.topicsByChapter[c._id] || []).filter(topicShown);
    if ((needle || statusF) && roots.length === 0 && !nameMatch(c)) return null;
    const isOpen = openCh.has(c._id) || Boolean(needle);
    const all = tree.topics.filter((x) => x.chapter === c._id);
    return (
      <div key={c._id} className="rounded-lg border border-slate-200 bg-white" {...reorder.props(c._id, `chapter:${subj._id}`)}>
        <div className="group flex items-center gap-2 px-3 py-2">
          <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300 group-hover:text-slate-500" />
          <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => flip(openCh, setOpenCh, c._id)}>
            {isOpen ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
            <span className={cx('truncate font-semibold', c.isActive === false ? 'text-slate-400 line-through' : 'text-slate-900')}>{loc(c.name, lang)}</span>
            <span className="shrink-0 text-xs text-slate-500">{t('syl.topicsN', { count: all.length })}</span>
          </button>
          <EnumBadge value={c.status} />
          {rowActions('chapter', c, (
            <>
              <button type="button" className="icon-btn hover:text-brand-700" title={c.status === 'published' ? t('syl.unpublish') : t('syl.publish')} onClick={() => setStatus('chapter', [c._id], c.status === 'published' ? 'draft' : 'published')}>
                {c.status === 'published' ? <EyeOff className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              </button>
              <button type="button" className="icon-btn hover:text-brand-700" title={t('syl.addTopic')} onClick={() => { setForm({ kind: 'topic', row: { chapter: c._id, parent: null } }); setOpenCh((s) => new Set(s).add(c._id)); }}>
                <Plus className="h-4 w-4" />
              </button>
            </>
          ))}
        </div>
        {isOpen && (
          <div>
            {roots.map((tp) => renderTopic(tp, 0, `topic:${c._id}:root`))}
            {roots.length === 0 && <p className="border-t border-slate-100 px-10 py-3 text-xs text-slate-400">{t('syl.noTopics')}</p>}
          </div>
        )}
      </div>
    );
  };

  const hoverActions = 'flex items-center md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:focus-within:opacity-100';

  const renderSubject = (s) => {
    const chapters = tree.chaptersBySubject[s._id] || [];
    const visible = chapters.filter((c) => !(needle || statusF) || (tree.topicsByChapter[c._id] || []).some(topicShown) || nameMatch(c));
    if ((needle || statusF) && visible.length === 0 && !nameMatch(s)) return null;
    const isOpen = openSub.has(s._id) || Boolean(needle);
    const topicCount = tree.topics.filter((x) => x.subject === s._id).length;
    const empty = chapters.length === 0;
    return (
      <article key={s._id} className="card overflow-hidden transition-shadow hover:shadow-md" {...reorder.props(s._id, 'subject')}>
        <div className="group flex items-center gap-2 px-3 py-3 sm:gap-3">
          <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300 group-hover:text-slate-500" />
          <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => flip(openSub, setOpenSub, s._id)}>
            {isOpen ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
            {s.image ? <img src={fileUrl(s.image)} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Layers className="h-5 w-5" /></span>}
            <span className="min-w-0">
              <span className={cx('block truncate font-semibold', s.isActive === false ? 'text-slate-400 line-through' : 'text-slate-900')}>{loc(s.name, lang)}</span>
              <span className="block text-xs text-slate-500">{empty ? t('syl.noChapters') : `${t('syl.chaptersN', { count: chapters.length })} · ${t('syl.topicsN', { count: topicCount })}`}</span>
            </span>
          </button>
          {empty && (
            <button type="button" className="btn btn-outline btn-sm shrink-0" onClick={() => { setForm({ kind: 'chapter', row: { subject: s._id } }); setOpenSub((st) => new Set(st).add(s._id)); }}>
              <Plus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{t('syl.addChapter')}</span>
            </button>
          )}
          {s.status === 'draft' ? (
            <button type="button" className="btn btn-sm shrink-0 bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-300 hover:bg-amber-100" title={t('syl.publish')} onClick={() => setStatus('subject', [s._id], 'published')}>
              <Send className="h-3.5 w-3.5" /> {t('syl.publish')}
            </button>
          ) : (
            <EnumBadge value={s.status} />
          )}
          <span className={hoverActions}>
            {!empty && (
              <button type="button" className="icon-btn hover:text-brand-700" title={t('syl.addChapter')} onClick={() => { setForm({ kind: 'chapter', row: { subject: s._id } }); setOpenSub((st) => new Set(st).add(s._id)); }}>
                <Plus className="h-4 w-4" />
              </button>
            )}
            {s.status === 'published' && (
              <button type="button" className="icon-btn hover:text-brand-700" title={t('syl.unpublish')} onClick={() => setStatus('subject', [s._id], 'draft')}><EyeOff className="h-4 w-4" /></button>
            )}
            {rowActions('subject', s)}
          </span>
        </div>
        {isOpen && (
          <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 p-3">
            {visible.map((c) => renderChapter(c, s))}
            {visible.length === 0 && (
              <button type="button" className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-4 text-sm text-slate-500 hover:border-brand-400 hover:text-brand-700" onClick={() => setForm({ kind: 'chapter', row: { subject: s._id } })}>
                <Plus className="h-4 w-4" /> {t('syl.addChapter')}
              </button>
            )}
          </div>
        )}
      </article>
    );
  };

  const FORMS = {
    syllabus: { endpoint: '/syllabi', fields: syllabusFields, title: 'syl.syllabus' },
    subject: { endpoint: '/subjects', fields: subjectFields, title: 'syl.subject' },
    chapter: { endpoint: '/chapters', fields: chapterFields, title: 'syl.chapter' },
    topic: { endpoint: '/topics', fields: topicFields, title: 'syl.topic' },
  };
  const cur = form && FORMS[form.kind];
  const extraPayload = form && form.row && !form.row._id ? (form.kind === 'chapter' ? { subject: form.row.subject } : form.kind === 'topic' ? { chapter: form.row.chapter, parent: form.row.parent || null } : undefined) : undefined;
  const editPayload = form && form.row?._id && form.kind === 'topic' ? { chapter: form.row.chapter, parent: form.row.parent || null } : form && form.row?._id && form.kind === 'chapter' ? { subject: form.row.subject } : undefined;

  return (
    <div className="fade-in">
      <PageHeader
        title={t('nav.syllabus')}
        subtitle={t('syl.subtitle')}
        actions={
          <div className="relative flex items-center gap-2">
            <button type="button" className="btn btn-primary" onClick={() => setForm({ kind: 'subject', row: null })}><Plus className="h-4 w-4" /> {t('syl.addSubject')}</button>
            <button type="button" className="btn btn-outline px-2.5" aria-label={t('common.actions')} onClick={() => setMenu((m) => !m)}><EllipsisVertical className="h-4 w-4" /></button>
            {menu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                <div className="absolute right-0 top-full z-40 mt-1 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
                  {[
                    [Plus, t('syl.newSyllabus'), () => setForm({ kind: 'syllabus', row: null })],
                    [Upload, t('syl.import'), () => setImportOpen(true)],
                    [Download, t('syl.export'), exportCsv],
                  ].map(([Icon, label, fn]) => (
                    <button key={label} type="button" className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50" onClick={() => { setMenu(false); fn(); }}>
                      <Icon className="h-4 w-4 text-slate-500" /> {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [Layers, t('syl.subject'), tree.subjects.length],
          [BookOpen, t('syl.chapter'), tree.chapters.length],
          [ListTree, t('syl.topic'), tree.topics.length],
          [Send, t('enums.status.published'), tree.topics.filter((x) => x.status === 'published').length],
        ].map(([Icon, label, n]) => (
          <div key={label} className="card flex items-center gap-3 px-4 py-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon className="h-4 w-4" /></span>
            <div><p className="text-lg font-bold leading-5 text-slate-900">{n}</p><p className="text-xs text-slate-500">{label}</p></div>
          </div>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-[1fr_1fr_auto] gap-2 sm:flex sm:flex-row">
        <div className="relative col-span-3 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder={t('syl.searchAll')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input sm:w-52" value={sylF} onChange={(e) => setSylF(e.target.value)}>
          <option value="">{t('syl.allSyllabi')}</option>
          {tree.syllabi.map((s) => <option key={s._id} value={s._id}>{loc(s.name, lang)}</option>)}
        </select>
        <select className="input sm:w-44" value={statusF} onChange={(e) => setStatusF(e.target.value)}>
          <option value="">{t('common.all')} · {t('syl.status')}</option>
          <option value="published">{t('enums.status.published')}</option>
          <option value="draft">{t('enums.status.draft')}</option>
        </select>
        <button type="button" className="btn btn-outline" title={t('syl.expandAll')} onClick={() => { const all = openSub.size === 0; setOpenSub(all ? new Set(tree.subjects.map((x) => x._id)) : new Set()); setOpenCh(all ? new Set(tree.chapters.map((x) => x._id)) : new Set()); }}>
          {openSub.size === 0 ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
          <span className="sr-only lg:not-sr-only">{openSub.size === 0 ? t('syl.expandAll') : t('syl.collapseAll')}</span>
        </button>
      </div>

      {sel.size > 0 && (
        <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg">
          <span className="mr-2 font-semibold">{t('common.selected', { count: sel.size })}</span>
          <button type="button" className="btn btn-sm bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => bulk('publish')}><Send className="h-3.5 w-3.5" /> {t('syl.publish')}</button>
          <button type="button" className="btn btn-sm bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => bulk('draft')}><EyeOff className="h-3.5 w-3.5" /> {t('syl.unpublish')}</button>
          <button type="button" className="btn btn-sm bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => bulk('enable')}><Power className="h-3.5 w-3.5" /> {t('syl.enable')}</button>
          <button type="button" className="btn btn-sm bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => bulk('disable')}><Power className="h-3.5 w-3.5" /> {t('syl.disable')}</button>
          <button type="button" className="btn btn-sm bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => setMoveOpen('move')}><FolderInput className="h-3.5 w-3.5" /> {t('syl.move')}</button>
          <button type="button" className="btn btn-sm bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => setMoveOpen('copy')}><Copy className="h-3.5 w-3.5" /> {t('syl.copy')}</button>
          {isAdmin && <button type="button" className="btn btn-sm bg-red-500/80 text-white hover:bg-red-500" disabled={busy} onClick={() => setDel({ kind: 'bulk' })}><Trash2 className="h-3.5 w-3.5" /> {t('common.delete')}</button>}
          <button type="button" className="btn btn-ghost btn-sm ml-auto text-white/80 hover:bg-white/10" onClick={() => setSel(new Set())}>{t('common.clear')}</button>
        </div>
      )}

      {tree.loading ? (
        <PageLoader />
      ) : tree.subjects.length === 0 && tree.syllabi.length === 0 ? (
        <div className="card"><EmptyState title={t('syl.noSyllabusYet')} description={t('syl.startHint')} /></div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.syllabus?._id || 'none'}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">{g.syllabus ? loc(g.syllabus.name, lang) : t('syl.unassigned')}</h2>
                {g.syllabus && <EnumBadge value={g.syllabus.status} />}
                {g.syllabus?.isActive === false && <Badge>{t('syl.disabled')}</Badge>}
                {g.syllabus && (
                  <span className="ml-auto flex">
                    <button type="button" className="icon-btn hover:text-brand-700" title={g.syllabus.status === 'published' ? t('syl.unpublish') : t('syl.publish')} onClick={() => setStatus('syllabus', [g.syllabus._id], g.syllabus.status === 'published' ? 'draft' : 'published')}>
                      {g.syllabus.status === 'published' ? <EyeOff className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                    </button>
                    <button type="button" className="icon-btn hover:text-brand-700" onClick={() => setForm({ kind: 'syllabus', row: g.syllabus })}><Pencil className="h-4 w-4" /></button>
                    {isAdmin && <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" onClick={() => setDel({ kind: 'syllabus', row: g.syllabus })}><Trash2 className="h-4 w-4" /></button>}
                  </span>
                )}
              </div>
              <div className="space-y-3">
                {g.subjects.map(renderSubject)}
                {g.subjects.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-400">{t('syl.noSubjectsInSyllabus')}</p>}
              </div>
            </section>
          ))}
        </div>
      )}

      {cur && (
        <ResourceForm
          open
          onClose={() => setForm(null)}
          endpoint={cur.endpoint}
          fields={cur.fields}
          row={form.row}
          size="md"
          extraPayload={extraPayload || editPayload}
          title={`${form.row?._id ? t('common.edit') : t('common.add')} · ${t(cur.title)}`}
          onSaved={() => reload()}
        />
      )}

      <ConfirmDialog
        open={Boolean(del)}
        onClose={() => setDel(null)}
        onConfirm={del?.kind === 'bulk' ? async () => { setDel(null); await bulk('delete'); } : confirmDelete}
        loading={busy}
        message={del?.kind === 'bulk' ? t('syl.confirmBulkDelete', { count: sel.size }) : t('common.confirmDeleteMsg', { name: del?.row ? loc(del.row.name, lang) : '' })}
      />

      <MoveCopyModal open={Boolean(moveOpen)} mode={moveOpen} tree={tree} lang={lang} count={sel.size} busy={busy} onClose={() => setMoveOpen(null)} onConfirm={(chapter, parent) => bulk(moveOpen, { chapter, parent })} exclude={sel} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} onDone={reload} />
    </div>
  );
}

function MoveCopyModal({ open, mode, tree, lang, count, busy, onClose, onConfirm, exclude }) {
  const { t } = useTranslation();
  const [subject, setSubject] = useState('');
  const [chapter, setChapter] = useState('');
  const [parent, setParent] = useState('');
  const chapters = tree.chaptersBySubject[subject] || [];
  const flat = (id, depth = 0) => (tree.topicsByChapter[id] || []).flatMap((tp) => walk(tp, depth));
  const walk = (tp, depth) => (exclude.has(tp._id) ? [] : [{ tp, depth }, ...(tree.kids[tp._id] || []).flatMap((k) => walk(k, depth + 1))]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${t(mode === 'copy' ? 'syl.copy' : 'syl.move')} · ${t('syl.topicsN', { count })}`}
      subtitle={t('syl.moveHint')}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={!chapter || busy} onClick={() => onConfirm(chapter, parent || null)}>
            {busy && <Spinner className="h-4 w-4" />} {t(mode === 'copy' ? 'syl.copy' : 'syl.move')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="label">{t('syl.subject')}</label>
          <select className="input" value={subject} onChange={(e) => { setSubject(e.target.value); setChapter(''); setParent(''); }}>
            <option value="">{t('common.select')}</option>
            {tree.subjects.map((s) => <option key={s._id} value={s._id}>{loc(s.name, lang)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('syl.chapter')}</label>
          <select className="input" value={chapter} onChange={(e) => { setChapter(e.target.value); setParent(''); }} disabled={!subject}>
            <option value="">{t('common.select')}</option>
            {chapters.map((c) => <option key={c._id} value={c._id}>{loc(c.name, lang)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('syl.placeUnder')}</label>
          <select className="input" value={parent} onChange={(e) => setParent(e.target.value)} disabled={!chapter}>
            <option value="">{t('syl.topLevel')}</option>
            {chapter && flat(chapter).map(({ tp, depth }) => <option key={tp._id} value={tp._id}>{`${'— '.repeat(depth)}${loc(tp.name, lang)}`}</option>)}
          </select>
        </div>
      </div>
    </Modal>
  );
}

function ImportModal({ open, onClose, onDone }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [status, setStatus] = useState('draft');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const onFile = (file) => {
    if (!file) return;
    setFileName(file.name);
    setResult(null);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, ''),
      complete: (res) => setRows(res.data),
      error: () => toast.error(t('common.error')),
    });
  };
  const template = () =>
    downloadCsv('syllabus-template.csv', [
      IMPORT_COLUMNS,
      ['', 'Subject A', 'Chapter 1', 'Topic 1', 'Subtopic 1.1', '', 'What this covers', 'medium', '45', '', '', '', '', '', '', '', ''],
      ['', 'Subject A', 'Chapter 1', 'Topic 2', '', '', '', 'easy', '30', '', '', '', '', '', '', '', ''],
    ]);
  const run = async () => {
    setBusy(true);
    try {
      const res = await api.post('/syllabus/import', { rows, status });
      setResult(res.data);
      toast.success(res.data.message);
      onDone();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const close = () => { setRows([]); setFileName(''); setResult(null); onClose(); };
  return (
    <Modal
      open={open}
      onClose={close}
      title={t('syl.import')}
      subtitle={t('syl.importHint')}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={close}>{t('common.close')}</button>
          <button type="button" className="btn btn-primary" disabled={!rows.length || busy} onClick={run}>
            {busy && <Spinner className="h-4 w-4" />} {t('syl.importRows', { count: rows.length })}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <button type="button" className="btn btn-outline btn-sm" onClick={template}><Download className="h-4 w-4" /> {t('common.template')}</button>
        <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 p-4 hover:bg-slate-50">
          <Upload className="h-5 w-5 text-brand-700" />
          <span className="text-sm text-slate-700">{fileName || t('syl.chooseCsv')}</span>
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <div>
          <label className="label">{t('syl.importAs')}</label>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="draft">{t('enums.status.draft')}</option>
            <option value="published">{t('enums.status.published')}</option>
          </select>
        </div>
        {result && (
          <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            {result.message}
            {result.data.failed > 0 && <p className="mt-1 text-red-700">{t('syl.rowsFailed', { count: result.data.failed })}: {result.data.errors.map((e) => `#${e.row} ${e.message}`).join('; ')}</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
