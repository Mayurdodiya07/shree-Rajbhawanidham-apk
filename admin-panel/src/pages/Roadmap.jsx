import { useMemo, useState } from 'react';
import { CalendarRange, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import useList from '../hooks/useList';
import ResourceForm from '../components/form/ResourceForm';
import { ConfirmDialog } from '../components/ui/Modal';
import { Badge, EmptyState, EnumBadge, PageHeader, PageLoader } from '../components/ui';
import { cx, loc } from '../utils/format';
import RoadmapPlanner from '../components/syllabus/RoadmapPlanner';

const YEAR_TONE = {
  1: 'from-sky-600 to-sky-700',
  2: 'from-amber-500 to-amber-600',
  3: 'from-emerald-600 to-emerald-700',
};

export default function Roadmap() {
  const { t, i18n } = useTranslation();
  const { isAdmin } = useAuth();
  const list = useList('/quarters', { limit: 100, sort: 'quarterNo' });
  const [year, setYear] = useState('all');
  const [formRow, setFormRow] = useState(undefined);
  const [plan, setPlan] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fields = useMemo(
    () => [
      { name: 'year', labelKey: 'f.year', type: 'select', required: true, default: '1', options: [1, 2, 3].map((n) => ({ value: String(n), label: t('rm.year', { n }) })) },
      { name: 'quarterNo', labelKey: 'f.quarterNo', type: 'number', required: true, min: 1, max: 12 },
      { name: 'monthFrom', labelKey: 'f.monthFrom', type: 'number', min: 1, max: 36 },
      { name: 'monthTo', labelKey: 'f.monthTo', type: 'number', min: 1, max: 36 },
      { name: 'title', labelKey: 'f.title', type: 'l10n', required: true },
      { name: 'theme', labelKey: 'f.theme', type: 'text' },
      { name: 'startDate', labelKey: 'syl.startDate', type: 'date' },
      { name: 'endDate', labelKey: 'syl.endDate', type: 'date' },
      { name: 'targetDate', labelKey: 'syl.target', type: 'date' },
      { name: 'studyHours', labelKey: 'syl.studyHours', type: 'number', min: 0 },
      { name: 'priority', labelKey: 'syl.priority', type: 'select', default: 'medium', options: ['low', 'medium', 'high'].map((p) => ({ value: p, label: t(`syl.p_${p}`) })) },
      { name: 'batch', labelKey: 'f.batch', type: 'relation', relation: { endpoint: '/batches', label: (r) => r.name } },
      { name: 'topics', labelKey: 'f.topics', type: 'topics' },
      { name: 'isPublished', labelKey: 'f.published', type: 'checkbox', default: true },
    ],
    [t]
  );

  const grouped = useMemo(() => {
    const g = { 1: [], 2: [], 3: [] };
    list.rows.forEach((q) => g[q.year]?.push(q));
    return g;
  }, [list.rows]);

  const remove = async () => {
    setDeleting(true);
    try {
      await api.delete(`/quarters/${toDelete._id}`);
      toast.success(t('common.deleted'));
      setToDelete(null);
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setDeleting(false);
    }
  };

  const years = year === 'all' ? [1, 2, 3] : [Number(year)];

  return (
    <div className="fade-in">
      <PageHeader
        title={t('nav.roadmap')}
        subtitle={t('sub.roadmap')}
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setFormRow(null)}>
            <Plus className="h-4 w-4" /> {t('rm.add')}
          </button>
        }
      />

      <div className="mb-5 inline-flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200">
        {['all', '1', '2', '3'].map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => setYear(y)}
            className={cx('rounded-lg px-4 py-1.5 text-sm font-medium transition', year === y ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}
          >
            {y === 'all' ? t('common.all') : t('rm.year', { n: y })}
          </button>
        ))}
      </div>

      {list.loading && list.rows.length === 0 ? (
        <PageLoader />
      ) : (
        <div className="space-y-8">
          {years.map((y) => (
            <section key={y}>
              <div className={cx('mb-3 flex items-center justify-between rounded-xl bg-gradient-to-r px-4 py-3 text-white', YEAR_TONE[y])}>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-white/75">{t('rm.year', { n: y })}</p>
                  <h2 className="text-lg font-bold">{t(`rm.y${y}`)}</h2>
                </div>
                <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">{grouped[y].length}/4</span>
              </div>

              {grouped[y].length === 0 ? (
                <div className="card"><EmptyState title={t('rm.empty')} description=" " /></div>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {grouped[y].map((q) => (
                    <article key={q._id} className="card flex flex-col">
                      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
                        <div className="min-w-0">
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <Badge tone="brand">{t('rm.quarter', { n: q.quarterNo })}</Badge>
                            {q.monthFrom && <span className="text-xs text-slate-500">{t('rm.months', { from: q.monthFrom, to: q.monthTo })}</span>}
                            {!q.isPublished && <EnumBadge value="draft" />}
                          </div>
                          <h3 className="font-semibold text-slate-900">{loc(q.title, i18n.language)}</h3>
                        </div>
                        <div className="flex shrink-0 items-center">
                          <button type="button" className="btn btn-outline btn-sm mr-1" onClick={() => setPlan(q)}>
                            <CalendarRange className="h-4 w-4" /> {t('syl.plan')}
                          </button>
                          <button type="button" className="icon-btn hover:text-brand-700" onClick={() => setFormRow(q)} aria-label={t('common.edit')}>
                            <Pencil className="h-4 w-4" />
                          </button>
                          {isAdmin && (
                            <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" onClick={() => setToDelete(q)} aria-label={t('common.delete')}>
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </header>
                      <ul className="flex-1 divide-y divide-slate-100">
                        {q.topics.map((tp, i) => (
                          <li key={i} className="px-4 py-2.5">
                            <p className="text-sm font-medium text-slate-800">{tp.subject}</p>
                            {tp.sources && <p className="mt-0.5 text-xs text-slate-500">{tp.sources}</p>}
                            {tp.target && (
                              <p className="mt-1 flex items-start gap-1.5 text-xs text-brand-700">
                                <Target className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {tp.target}
                              </p>
                            )}
                          </li>
                        ))}
                        {q.topics.length === 0 && <li className="px-4 py-4 text-center text-xs text-slate-400">{t('common.noData')}</li>}
                      </ul>
                    </article>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {plan && <RoadmapPlanner quarter={plan} onClose={() => setPlan(null)} onChanged={list.reload} />}
      <ResourceForm
        open={formRow !== undefined}
        onClose={() => setFormRow(undefined)}
        endpoint="/quarters"
        fields={fields}
        row={formRow}
        size="lg"
        title={`${formRow ? t('common.edit') : t('rm.add')} · ${t('nav.roadmap')}`}
        onSaved={list.reload}
      />
      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={remove}
        loading={deleting}
        message={t('common.confirmDeleteMsg', { name: toDelete ? loc(toDelete.title, i18n.language) : '' })}
      />
    </div>
  );
}
