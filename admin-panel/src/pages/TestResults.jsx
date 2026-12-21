import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ChartColumn, Medal, TrendingDown, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useList from '../hooks/useList';
import { Avatar, Badge, Card, PageHeader, StatCard } from '../components/ui';
import DataTable from '../components/ui/DataTable';
import Pagination from '../components/ui/Pagination';
import ExportMenu from '../components/ui/ExportMenu';
import { fetchAll, tableData } from '../utils/exporter';
import { fmtDateTime, loc } from '../utils/format';
import { useCrumb } from '../components/layout/Breadcrumbs';

const fmtTime = (s) => (s ? `${Math.floor(s / 60)}m ${s % 60}s` : '—');

export default function TestResults() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const list = useList(`/tests/${id}/results`, { limit: 10 });
  const test = list.extra.test;
  const summary = list.extra.summary;
  useCrumb(test ? `${loc(test.title, i18n.language)} · ${t('plus.bc.results')}` : ''); // Dashboard › Academics › Tests › <test> · Results

  const columns = [
    {
      key: 'rank', header: t('tr.rank'), className: 'w-16',
      render: (r) =>
        r.rank <= 3 ? (
          <span className="inline-flex items-center gap-1 font-bold text-gold-600"><Medal className="h-4 w-4" /> {r.rank}</span>
        ) : (
          <span className="font-semibold text-slate-600">{r.rank}</span>
        ),
    },
    {
      key: 'student', header: t('tr.student'),
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.student?.name} />
          <div>
            <p className="font-medium text-slate-900">{r.student?.name}</p>
            <p className="text-xs text-slate-500">{r.student?.rollNo}</p>
          </div>
        </div>
      ),
    },
    { key: 'score', header: t('tr.score'), render: (r) => <span className="font-bold text-brand-700">{r.score}{test?.totalMarks ? ` / ${test.totalMarks}` : ''}</span> },
    { key: 'correct', header: t('tr.correct'), render: (r) => <Badge tone="green">{r.correct}</Badge> },
    { key: 'wrong', header: t('tr.wrong'), render: (r) => <Badge tone="red">{r.wrong}</Badge> },
    { key: 'unanswered', header: t('tr.skipped'), render: (r) => <Badge>{r.unanswered}</Badge> },
    { key: 'time', header: t('tr.time'), render: (r) => fmtTime(r.timeTakenSeconds) },
    { key: 'at', header: t('tr.submitted'), render: (r) => fmtDateTime(r.submittedAt) },
  ];

  const getExport = async () => tableData(columns, await fetchAll(`/tests/${id}/results`));

  return (
    <div className="fade-in">
      <PageHeader
        actions={<ExportMenu title={test ? `${t('tr.title')}: ${loc(test.title, i18n.language)}` : t('tr.title')} filename="test-results" getData={getExport} disabled={list.loading || list.meta.total === 0} />}
        back={
          <Link to="/tests" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-brand-700">
            <ArrowLeft className="h-4 w-4" /> {t('common.back')}
          </Link>
        }
        title={test ? `${t('tr.title')}: ${loc(test.title, i18n.language)}` : t('tr.title')}
      />
      {summary && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard icon={ChartColumn} tone="blue" label={t('tr.attempts')} value={list.meta.total} />
          <StatCard icon={ChartColumn} tone="gold" label={t('tr.average')} value={summary.average} />
          <StatCard icon={TrendingUp} tone="green" label={t('tr.highest')} value={summary.highest} />
          <StatCard icon={TrendingDown} tone="amber" label={t('tr.lowest')} value={summary.lowest} />
        </div>
      )}
      <Card bodyClass="p-0">
        <DataTable columns={columns} rows={list.rows} loading={list.loading} />
        <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      </Card>
    </div>
  );
}
