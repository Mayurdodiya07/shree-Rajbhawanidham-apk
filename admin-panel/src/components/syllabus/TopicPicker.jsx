import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { cx, loc } from '../../utils/format';
import { Badge, Spinner } from '../ui';

/**
 * Pick topics from the admin's own syllabus: subject > chapter (expandable) > topics > subtopics.
 * value = array of topic ids; `tree` comes from useTree(). Topics can be added on the spot.
 * Shows how many topics are selected and how many questions are available for them.
 */
export default function TopicPicker({ tree, value, onChange, maxHeight = 'max-h-[52vh]', allowCreate = true }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [subject, setSubject] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const [adding, setAdding] = useState(null); // { chapter, parent }
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const picked = useMemo(() => new Set(value), [value]);

  const needle = q.trim().toLowerCase();
  const matches = (tp) => !needle || ['en', 'gu', 'hi'].some((l) => (tp.name?.[l] || '').toLowerCase().includes(needle));
  // a topic is shown when it or anything below it matches
  const shown = (tp) => matches(tp) || (tree.kids[tp._id] || []).some(shown);

  const toggleTopic = (tp) => {
    const ids = [tp._id, ...tree.descendants(tp._id)];
    const on = !picked.has(tp._id);
    const next = new Set(picked);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    onChange([...next]);
  };

  const chapterTopicIds = (c) => {
    const roots = tree.topicsByChapter[c._id] || [];
    return roots.flatMap((r) => [r._id, ...tree.descendants(r._id)]);
  };
  const toggleChapter = (c) => {
    const ids = chapterTopicIds(c);
    const all = ids.length > 0 && ids.every((id) => picked.has(id));
    const next = new Set(picked);
    ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
    onChange([...next]);
  };

  const create = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await api.post('/topics', { chapter: adding.chapter, parent: adding.parent || null, name: { en: name.trim() } });
      toast.success(t('common.saved'));
      setName('');
      setAdding(null);
      await tree.reload();
      onChange([...picked, res.data.data._id]);
      setOpen((s) => new Set(s).add(adding.chapter));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const AddRow = ({ chapter, parent, depth }) =>
    adding && adding.chapter === chapter && (adding.parent || null) === (parent || null) ? (
      <div className="flex items-center gap-2 py-1.5" style={{ paddingLeft: 12 + depth * 18 }}>
        <input autoFocus className="input h-8 py-1 text-sm" placeholder={t('syl.topicNameEn')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <button type="button" className="btn btn-primary btn-sm" onClick={create} disabled={saving}>
          {saving ? <Spinner className="h-3.5 w-3.5" /> : t('common.add')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(null)}>
          {t('common.cancel')}
        </button>
      </div>
    ) : null;

  const renderTopic = (tp, chapter, depth) => {
    if (!shown(tp)) return null;
    const kids = tree.kids[tp._id] || [];
    return (
      <div key={tp._id}>
        <div className="group flex items-center gap-2 rounded-md py-1.5 pr-2 hover:bg-slate-50" style={{ paddingLeft: 12 + depth * 18 }}>
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-700" checked={picked.has(tp._id)} onChange={() => toggleTopic(tp)} />
          <span className={cx('min-w-0 flex-1 truncate text-sm', tp.isActive === false ? 'text-slate-400 line-through' : 'text-slate-800')}>{loc(tp.name, lang)}</span>
          {tp.status === 'draft' && <Badge>{t('enums.status.draft')}</Badge>}
          <span className={cx('shrink-0 text-xs', tp.questions.usable ? 'text-emerald-700' : 'text-slate-400')} title={t('syl.questionsAvailable')}>
            {tp.questions.usable} Q
          </span>
          {allowCreate && (
            <button type="button" className="icon-btn h-6 w-6 opacity-0 group-hover:opacity-100" title={t('syl.addSubtopic')} onClick={() => { setAdding({ chapter, parent: tp._id }); setName(''); }}>
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <AddRow chapter={chapter} parent={tp._id} depth={depth + 1} />
        {kids.map((k) => renderTopic(k, chapter, depth + 1))}
      </div>
    );
  };

  const subjects = tree.subjects.filter((s) => !subject || s._id === subject);
  const totalQ = value.reduce((s, id) => s + (tree.topicById[id]?.questions.usable || 0), 0);

  return (
    <div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <select className="input sm:w-60" value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="">{t('syl.allSubjects')}</option>
          {tree.subjects.map((s) => (
            <option key={s._id} value={s._id}>
              {loc(s.name, lang)}
            </option>
          ))}
        </select>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder={t('syl.searchTopic')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className={cx('overflow-y-auto rounded-lg border border-slate-200', maxHeight)}>
        {tree.loading && (
          <div className="flex justify-center p-8 text-brand-700">
            <Spinner className="h-6 w-6" />
          </div>
        )}
        {!tree.loading && tree.subjects.length === 0 && <p className="p-6 text-center text-sm text-slate-500">{t('syl.noSyllabusYet')}</p>}
        {subjects.map((s) => {
          const chapters = tree.chaptersBySubject[s._id] || [];
          return (
            <div key={s._id} className="border-b border-slate-100 last:border-0">
              <div className="bg-slate-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{loc(s.name, lang)}</div>
              {chapters.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">{t('syl.noChapters')}</p>}
              {chapters.map((c) => {
                const roots = (tree.topicsByChapter[c._id] || []).filter(shown);
                if (needle && roots.length === 0) return null;
                const ids = chapterTopicIds(c);
                const n = ids.filter((id) => picked.has(id)).length;
                const isOpen = open.has(c._id) || Boolean(needle) || n > 0;
                return (
                  <div key={c._id}>
                    <div className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-brand-700"
                        checked={ids.length > 0 && n === ids.length}
                        ref={(el) => el && (el.indeterminate = n > 0 && n < ids.length)}
                        onChange={() => toggleChapter(c)}
                        disabled={ids.length === 0}
                        title={t('syl.selectAllInChapter')}
                      />
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        onClick={() => setOpen((st) => { const x = new Set(st); if (x.has(c._id)) x.delete(c._id); else x.add(c._id); return x; })}
                      >
                        {isOpen ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
                        <span className="truncate text-sm font-semibold text-slate-800">{loc(c.name, lang)}</span>
                      </button>
                      <span className="shrink-0 text-xs text-slate-500">
                        {n}/{ids.length}
                      </span>
                      {allowCreate && (
                        <button type="button" className="icon-btn h-6 w-6" title={t('syl.addTopic')} onClick={() => { setAdding({ chapter: c._id, parent: null }); setName(''); setOpen((st) => new Set(st).add(c._id)); }}>
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {isOpen && (
                      <div className="pb-1">
                        <AddRow chapter={c._id} parent={null} depth={0} />
                        {roots.map((tp) => renderTopic(tp, c._id, 0))}
                        {roots.length === 0 && !adding && <p className="px-9 py-1 text-xs text-slate-400">{t('syl.noTopics')}</p>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-slate-700">
          {t('syl.topicsSelected', { count: value.length })} · <span className="text-emerald-700">{t('syl.questionsTotal', { count: totalQ })}</span>
        </span>
        {value.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])}>
            {t('common.clear')}
          </button>
        )}
      </div>
    </div>
  );
}
