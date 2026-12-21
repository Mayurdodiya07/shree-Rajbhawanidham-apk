import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import Pagination from '../components/ui/Pagination';
import { Badge, EmptyState, PageHeader, PageLoader } from '../components/ui';
import ExportMenu from '../components/ui/ExportMenu';
import { fetchAll } from '../utils/exporter';
import { fmtDateTime } from '../utils/format';

const exportAudit = async (params) => {
  const rows = await fetchAll('/reports/audit', params);
  return { headers: ['When', 'Action', 'Entity', 'Summary', 'By'], rows: rows.map((r) => [fmtDateTime(r.createdAt), r.action, r.entity, r.summary, r.userName]) };
};

export default function AuditLog() {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const [meta, setMeta] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');

  useEffect(() => {
    const id = setTimeout(() => {
      api.get('/reports/audit', { params: { page, limit, q: q || undefined, entity: entity || undefined } })
        .then((r) => { setRows(r.data.data); setMeta(r.data.meta); })
        .catch((e) => toast.error(errMsg(e)));
    }, 250);
    return () => clearTimeout(id);
  }, [page, limit, q, entity]);

  return (
    <div className="fade-in">
      <PageHeader title={t('nav.audit')} subtitle={t('syl.auditSub')} actions={<ExportMenu title={t('nav.audit')} filename="audit-log" getData={() => exportAudit({ q: q || undefined, entity: entity || undefined })} disabled={!rows || rows.length === 0} />} />
      <div className="card mb-4 grid gap-2 p-3 sm:grid-cols-3">
        <input className="input sm:col-span-2" placeholder={t('common.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="input" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}>
          <option value="">{t('common.all')}</option>
          {['Syllabus', 'Subject', 'Chapter', 'Topic', 'Question', 'Test', 'RoadmapItem'].map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
      {!rows ? <PageLoader /> : rows.length === 0 ? <div className="card"><EmptyState title={t('common.noData')} description=" " /></div> : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r._id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="w-40 shrink-0 text-xs text-slate-500">{fmtDateTime(r.createdAt)}</span>
                <Badge tone={r.action === 'delete' ? 'red' : r.action === 'publish' ? 'green' : 'brand'}>{r.action}</Badge>
                <Badge>{r.entity}</Badge>
                <span className="min-w-0 flex-1 truncate text-slate-800">{r.summary}</span>
                <span className="text-xs text-slate-500">{r.userName}</span>
              </li>
            ))}
          </ul>
          <Pagination meta={meta} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} limits={[25, 50, 100]} />
        </div>
      )}
    </div>
  );
}
