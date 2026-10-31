import { useState } from 'react';
import { ListChecks, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useList from '../../hooks/useList';
import { loc } from '../../utils/format';
import Modal from '../ui/Modal';
import Pagination from '../ui/Pagination';
import { EnumBadge, Spinner } from '../ui';
import { Select, useRelationOptions } from './FormFields';

/** Select questions across pages for a test. value = array of question ids */
export default function QuestionPicker({ value = [], onChange }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const list = useList('/questions', { limit: 10 });
  const subjects = useRelationOptions('/subjects');

  const openPicker = () => {
    setPicked(new Set(value));
    setOpen(true);
  };
  const toggle = (id) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pageIds = list.rows.map((r) => r._id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => picked.has(id));
  const togglePage = () =>
    setPicked((s) => {
      const n = new Set(s);
      pageIds.forEach((id) => (allOnPage ? n.delete(id) : n.add(id)));
      return n;
    });

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-slate-300 p-3">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <ListChecks className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800">{t('f.questionsCount', { count: value.length })}</p>
        </div>
        {value.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])}>
            {t('common.clear')}
          </button>
        )}
        <button type="button" className="btn btn-outline btn-sm" onClick={openPicker}>
          {t('f.pickQuestions')}
        </button>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="xl"
        title={t('f.pickQuestions')}
        subtitle={t('common.selected', { count: picked.size })}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onChange([...picked]);
                setOpen(false);
              }}
            >
              {t('common.save')} ({picked.size})
            </button>
          </>
        }
      >
        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder={t('common.search')} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
          </div>
          <div className="sm:w-56">
            <Select
              value={list.filters.subject || ''}
              onChange={(v) => list.setFilter('subject', v)}
              placeholder={t('common.all')}
              options={subjects.rows.map((s) => ({ value: s._id, label: loc(s.name, i18n.language) }))}
            />
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200">
          <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2">
            <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={allOnPage} onChange={togglePage} aria-label="Select page" />
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('f.question')}</span>
          </div>
          {list.loading && list.rows.length === 0 && (
            <div className="flex justify-center p-8 text-brand-700">
              <Spinner className="h-6 w-6" />
            </div>
          )}
          <ul className="divide-y divide-slate-100">
            {list.rows.map((q) => (
              <li key={q._id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-slate-50">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={picked.has(q._id)} onChange={() => toggle(q._id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-slate-800">{loc(q.question, i18n.language)}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {q.subject && <span>{loc(q.subject.name, i18n.language)}</span>}
                      <EnumBadge group="difficulty" value={q.difficulty} />
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} limits={[10, 20, 50]} />
        </div>
      </Modal>
    </>
  );
}
