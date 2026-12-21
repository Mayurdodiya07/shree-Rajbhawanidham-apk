import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChartColumn, Copy, FileImage, FileUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import useList from '../hooks/useList';
import { ConfirmDialog } from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import { Badge, EmptyState, EnumBadge, PageHeader, PageLoader } from '../components/ui';
import { fmtDateTime, loc } from '../utils/format';
import ImportPaperModal from '../components/ImportPaperModal';

const TYPES = ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'];

export default function Tests() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const nav = useNavigate();
  const { isAdmin } = useAuth();
  const list = useList('/tests', { limit: 10 });
  const [del, setDel] = useState(null);
  const [importOpen, setImportOpen] = useState(false);

  const duplicate = async (r) => {
    try {
      const res = await api.post(`/tests/${r._id}/duplicate`, {});
      toast.success(t('syl.duplicated'));
      nav(res.data.data.format === 'document' ? `/tests/${res.data.data._id}/document` : `/tests/${res.data.data._id}/edit`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const editPath = (r) => (r.format === 'document' ? `/tests/${r._id}/document` : `/tests/${r._id}/edit`);
  const remove = async () => {
    try {
      await api.delete(`/tests/${del._id}`);
      toast.success(t('common.deleted'));
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setDel(null);
  };

  return (
    <div className="fade-in">
      <PageHeader title={t('nav.tests')} subtitle={t('syl.testsSub')} actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setImportOpen(true)} title={t('doc.aiHint')}><FileUp className="h-4 w-4" /> {t('imp.button')}</button>
            <button type="button" className="btn btn-outline" onClick={() => nav('/tests/document/new')} title={t('doc.noAiHint')}><FileImage className="h-4 w-4" /> {t('doc.button')}</button>
            <button type="button" className="btn btn-primary" onClick={() => nav('/tests/new')}><Plus className="h-4 w-4" /> {t('syl.newTest')}</button>
          </>
        } />
      <div className="card mb-4 grid gap-2 p-3 sm:grid-cols-4">
        <input className="input sm:col-span-2" placeholder={t('common.search')} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
        <select className="input" value={list.filters.type || ''} onChange={(e) => list.setFilter('type', e.target.value)}>
          <option value="">{t('syl.allTypes')}</option>
          {TYPES.map((x) => <option key={x} value={x}>{t(`enums.testType.${x}`)}</option>)}
        </select>
        <select className="input" value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}>
          <option value="">{t('syl.allStatus')}</option>
          {['draft', 'published', 'closed'].map((x) => <option key={x} value={x}>{t(`enums.status.${x}`)}</option>)}
        </select>
      </div>

      {list.loading && list.rows.length === 0 ? <PageLoader /> : list.rows.length === 0 ? (
        <div className="card"><EmptyState title={t('common.noData')} description={t('common.noDataDesc')} /></div>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {list.rows.map((r) => (
              <li key={r._id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <button type="button" className="text-left font-semibold text-slate-900 hover:text-brand-700" onClick={() => nav(editPath(r))}>{loc(r.title, lang)}</button>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <Badge tone="violet">{t(`enums.testType.${r.type}`)}</Badge>
                    {r.format === 'document' && <Badge tone="amber">{t('doc.badge')}</Badge>}
                    <span>{t('syl.questionsN', { count: r.format === 'document' ? r.paper?.questionCount || 0 : r.questions?.length || 0 })}</span>
                    <span>{r.totalMarks} {t('syl.marksShort')} · {r.durationMinutes} min</span>
                    <span>{r.batch?.name || t('syl.allStudents')}</span>
                    {r.scheduledAt && <span>{fmtDateTime(r.scheduledAt)}</span>}
                    {r.mode && r.format !== 'document' && <span>{t(`syl.mode_${r.mode}`)}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <EnumBadge value={r.status} />
                  <button type="button" className="icon-btn hover:text-brand-700" title={t('common.edit')} onClick={() => nav(editPath(r))}><Pencil className="h-4 w-4" /></button>
                  <button type="button" className="icon-btn hover:text-brand-700" title={t('syl.duplicate')} onClick={() => duplicate(r)}><Copy className="h-4 w-4" /></button>
                  <button type="button" className="icon-btn hover:text-brand-700" title={t('tests.results')} onClick={() => nav(`/tests/${r._id}/results`)}><ChartColumn className="h-4 w-4" /></button>
                  {isAdmin && <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" onClick={() => setDel(r)}><Trash2 className="h-4 w-4" /></button>}
                </div>
              </li>
            ))}
          </ul>
          <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} limits={[10, 20, 50]} />
        </div>
      )}
      <ImportPaperModal open={importOpen} onClose={() => setImportOpen(false)} />
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={remove} message={t('common.confirmDeleteMsg', { name: del ? loc(del.title, lang) : '' })} />
    </div>
  );
}
