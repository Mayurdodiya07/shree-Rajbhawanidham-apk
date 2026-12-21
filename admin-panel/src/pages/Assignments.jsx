import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardCheck, Paperclip, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg, fileUrl } from '../api/client';
import useList from '../hooks/useList';
import { Badge, Card, EmptyState, EnumBadge, PageHeader, Spinner, Toggle } from '../components/ui';
import Modal, { ConfirmDialog } from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import ExportMenu from '../components/ui/ExportMenu';
import { Select } from '../components/form/FormFields';
import { cx, fmtDateTime, toDateTimeInput } from '../utils/format';
import { BatchSelect } from './Attendance';

const STATE_TONE = { not_submitted: 'slate', missing: 'red', submitted: 'blue', late: 'amber', evaluated: 'green', returned: 'violet' };

/* ---------- create / edit ---------- */
function AssignmentForm({ row, onClose, onSaved }) {
  const { t } = useTranslation();
  const [v, setV] = useState(() => ({
    title: row?.title || '', description: row?.description || '', batch: row?.batch?._id || row?.batch || '',
    students: (row?.students || []).map((s) => s._id || s), dueAt: row?.dueAt ? toDateTimeInput(row.dueAt) : '', maxMarks: row?.maxMarks ?? 10,
    allowLate: row?.allowLate ?? true, status: row?.status || 'published', attachments: row?.attachments || [],
  }));
  const [roster, setRoster] = useState([]);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = (k, val) => setV((s) => ({ ...s, [k]: val }));

  useEffect(() => {
    if (!v.batch) return setRoster([]);
    api.get('/students', { params: { batch: v.batch, status: 'active', limit: 100 } }).then((r) => setRoster(r.data.data)).catch(() => setRoster([]));
  }, [v.batch]);

  const upload = async (files) => {
    setUploading(true);
    try {
      for (const f of files) {
        const body = new FormData();
        body.append('file', f);
        const r = await api.post('/uploads', body, { timeout: 0 });
        setV((s) => ({ ...s, attachments: [...s.attachments, { url: r.data.data.url, name: r.data.data.name, size: r.data.data.size }] }));
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!v.title.trim() || !v.batch || !v.dueAt) return toast.error(`${t('mod.asg.title')}, ${t('mod.batch')}, ${t('mod.asg.dueAt')}`);
    setBusy(true);
    try {
      const payload = { ...v, dueAt: new Date(v.dueAt).toISOString(), maxMarks: Number(v.maxMarks) || 0 };
      const r = row ? await api.put(`/assignments/${row._id}`, payload) : await api.post('/assignments', payload);
      toast.success(r.data.message);
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const shown = roster.filter((s) => !filter || `${s.name} ${s.rollNo || ''}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={row ? t('mod.asg.edit') : t('mod.asg.add')}
      footer={<><button type="button" className="btn btn-outline" onClick={onClose}>{t('mod.cancel')}</button><button type="button" className="btn btn-primary" disabled={busy || uploading} onClick={save}>{busy ? t('mod.saving') : t('mod.save')}</button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2"><span className="label">{t('mod.asg.title')} *</span><input className="input" value={v.title} onChange={(e) => set('title', e.target.value)} /></label>
        <label className="sm:col-span-2"><span className="label">{t('mod.asg.description')}</span><textarea className="input" rows={4} value={v.description} onChange={(e) => set('description', e.target.value)} /></label>
        <div><span className="label">{t('mod.batch')} *</span><BatchSelect value={v.batch} onChange={(b) => setV((s) => ({ ...s, batch: b, students: [] }))} /></div>
        <label><span className="label">{t('mod.asg.dueAt')} *</span><input type="datetime-local" className="input" value={v.dueAt} onChange={(e) => set('dueAt', e.target.value)} /></label>
        <label><span className="label">{t('mod.asg.maxMarks')}</span><input type="number" min={0} className="input" value={v.maxMarks} onChange={(e) => set('maxMarks', e.target.value)} /></label>
        <div>
          <span className="label">{t('mod.asg.status')}</span>
          <Select value={v.status} onChange={(x) => set('status', x)} options={['draft', 'published', 'closed'].map((s) => ({ value: s, label: t(`enums.status.${s}`) }))} />
        </div>
        <div className="flex items-center gap-3 sm:col-span-2"><Toggle checked={v.allowLate} onChange={(x) => set('allowLate', x)} /><span className="text-sm text-slate-700">{t('mod.asg.allowLate')}</span></div>

        <div className="sm:col-span-2">
          <span className="label">{t('mod.asg.students')}</span>
          <p className="mb-2 text-xs text-slate-500">{t('mod.asg.studentsHint')}</p>
          {v.batch && roster.length > 0 && (
            <div className="rounded-xl border border-slate-200">
              <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                <Search className="h-4 w-4 text-slate-400" />
                <input className="w-full text-sm outline-none" placeholder={t('mod.search')} value={filter} onChange={(e) => setFilter(e.target.value)} />
                {v.students.length > 0 && <button type="button" className="text-xs text-brand-700" onClick={() => set('students', [])}>{v.students.length} ×</button>}
              </div>
              <ul className="max-h-48 overflow-y-auto">
                {shown.map((s) => (
                  <li key={s._id}>
                    <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-orange-50">
                      <input type="checkbox" checked={v.students.includes(s._id)} onChange={(e) => set('students', e.target.checked ? [...v.students, s._id] : v.students.filter((x) => x !== s._id))} />
                      {s.name} <span className="text-xs text-slate-400">{s.rollNo}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="sm:col-span-2">
          <span className="label">{t('mod.asg.attachments')}</span>
          <ul className="mb-2 space-y-1">
            {v.attachments.map((f, i) => (
              <li key={f.url} className="flex items-center gap-2 text-sm">
                <Paperclip className="h-4 w-4 text-slate-400" />
                <a href={fileUrl(f.url)} target="_blank" rel="noreferrer" className="truncate text-brand-700 hover:underline">{f.name || f.url}</a>
                <button type="button" className="icon-btn" aria-label="Remove" onClick={() => set('attachments', v.attachments.filter((_, k) => k !== i))}><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
          <label className="btn btn-outline cursor-pointer">
            {uploading ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />} {t('mod.asg.upload')}
            <input type="file" multiple className="hidden" accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.webp" onChange={(e) => e.target.files.length && upload([...e.target.files])} />
          </label>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- submissions + evaluation ---------- */
function Submissions({ id, onClose }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null); // { id, marks, feedback }
  const load = () => api.get(`/assignments/${id}/submissions`).then((r) => setData(r.data.data)).catch((e) => toast.error(errMsg(e)));
  useEffect(() => {
    load();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (status) => {
    try {
      const r = await api.put(`/assignment-submissions/${edit.id}`, { marks: edit.marks, feedback: edit.feedback, status });
      toast.success(r.data.message);
      setEdit(null);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const a = data?.assignment;
  return (
    <Modal open onClose={onClose} size="xl" title={a ? `${t('mod.asg.submissions')} · ${a.title}` : t('mod.asg.submissions')} subtitle={a ? `${a.batch?.name || ''} · ${t('mod.asg.due')}: ${fmtDateTime(a.dueAt)} · ${t('mod.asg.maxMarks')}: ${a.maxMarks}` : ''}>
      {!data ? (
        <div className="flex justify-center py-12"><Spinner className="h-7 w-7 text-brand-600" /></div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {data.rows.map(({ student, submission: s, state }) => (
            <li key={student._id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-900">{student.name}</span>
                <span className="text-xs text-slate-400">{student.rollNo}</span>
                <Badge tone={STATE_TONE[state]}>{t(`enums.asgState.${state}`)}</Badge>
                {s?.late && state !== 'late' && <Badge tone="amber">{t('mod.asg.late')}</Badge>}
                {s?.marks != null && s.status === 'evaluated' && <span className="text-sm font-semibold text-emerald-700">{s.marks} / {a.maxMarks}</span>}
                {s && <span className="ml-auto text-xs text-slate-400">{t('mod.asg.submittedAt')}: {fmtDateTime(s.submittedAt)}{s.resubmissions ? ` · ${t('mod.asg.resubmitted', { n: s.resubmissions })}` : ''}</span>}
              </div>
              {s && (
                <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
                  {s.text && <p className="whitespace-pre-wrap text-slate-700">{s.text}</p>}
                  {s.files?.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {s.files.map((f) => (
                        <a key={f.url} href={fileUrl(f.url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-brand-700 ring-1 ring-slate-200 hover:underline">
                          <Paperclip className="h-3.5 w-3.5" /> {f.name || 'file'}
                        </a>
                      ))}
                    </div>
                  )}
                  {s.feedback && edit?.id !== s._id && <p className="text-slate-600"><b>{t('mod.asg.feedback')}:</b> {s.feedback}</p>}
                  {edit?.id === s._id ? (
                    <div className="grid gap-2 sm:grid-cols-[120px_1fr_auto]">
                      <input type="number" min={0} max={a.maxMarks} className="input" placeholder={t('mod.asg.marks')} value={edit.marks} onChange={(e) => setEdit({ ...edit, marks: e.target.value })} />
                      <input className="input" placeholder={t('mod.asg.feedback')} value={edit.feedback} onChange={(e) => setEdit({ ...edit, feedback: e.target.value })} />
                      <div className="flex gap-2">
                        <button type="button" className="btn btn-primary" onClick={() => save('evaluated')}>{t('mod.asg.saveMarks')}</button>
                        <button type="button" className="btn btn-outline" onClick={() => save('returned')}>{t('mod.asg.returnBtn')}</button>
                        <button type="button" className="icon-btn" aria-label={t('mod.cancel')} onClick={() => setEdit(null)}><X className="h-4 w-4" /></button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="btn btn-outline" onClick={() => setEdit({ id: s._id, marks: s.marks ?? '', feedback: s.feedback || '' })}>
                      <ClipboardCheck className="h-4 w-4" /> {t('mod.asg.evaluate')}
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
          {!data.rows.length && <EmptyState title={t('mod.noData')} />}
        </ul>
      )}
    </Modal>
  );
}

/* ---------- report ---------- */
function Report() {
  const { t } = useTranslation();
  const [batch, setBatch] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!batch) return;
    setData(null);
    api.get('/assignments-report', { params: { batch } }).then((r) => setData(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, [batch]);
  const hA = [t('mod.asg.title'), t('mod.asg.due'), t('mod.asg.targets'), t('mod.asg.submitted'), t('mod.asg.late'), t('mod.asg.evaluated'), t('mod.asg.missing'), t('mod.asg.avg')];
  const hS = [t('mod.student'), t('mod.rollNo'), t('mod.asg.assigned'), t('mod.asg.submitted'), t('mod.asg.late'), t('mod.asg.missing'), t('mod.asg.avg')];
  const rA = useMemo(() => (data?.byAssignment || []).map((r) => [r.title, fmtDateTime(r.dueAt), r.targets, r.submitted, r.late, r.evaluated, r.missing, r.averagePercent ?? '']), [data]);
  const rS = useMemo(() => (data?.byStudent || []).map((r) => [r.name, r.rollNo || '', r.assigned, r.submitted, r.late, r.missing, r.averagePercent ?? '']), [data]);
  const Table = ({ headers, rows }) => (
    <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-sm">
      <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr>{headers.map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className={cx('px-3 py-2', k === 0 && 'font-medium text-slate-900')}>{c === '' ? '—' : c}</td>)}</tr>)}</tbody>
    </table></div>
  );
  return (
    <div className="space-y-4">
      <div className="w-full sm:w-64"><span className="label">{t('mod.batch')}</span><BatchSelect value={batch} onChange={setBatch} /></div>
      {!batch ? <EmptyState title={t('mod.selectBatch')} /> : !data ? <div className="flex justify-center py-12"><Spinner className="h-7 w-7 text-brand-600" /></div> : (
        <>
          <Card title={t('mod.asg.byAssignment')} action={<ExportMenu title={`${t('nav.assignments')} · ${data.batch.name}`} filename="assignments" getData={async () => ({ headers: hA, rows: rA })} disabled={!rA.length} />} bodyClass="p-0"><Table headers={hA} rows={rA} /></Card>
          <Card title={t('mod.asg.byStudent')} action={<ExportMenu title={`${t('nav.assignments')} · ${data.batch.name}`} filename="assignments-students" getData={async () => ({ headers: hS, rows: rS })} disabled={!rS.length} />} bodyClass="p-0"><Table headers={hS} rows={rS} /></Card>
        </>
      )}
    </div>
  );
}

export default function Assignments() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'list';
  const list = useList('/assignments', { limit: 10 });
  const [form, setForm] = useState(params.get('new') ? 'new' : null);
  const [subs, setSubs] = useState(null);
  const [del, setDel] = useState(null);
  const setTab = (k) => setParams((p) => { p.set('tab', k); p.delete('new'); return p; }, { replace: true });

  const remove = async () => {
    try {
      await api.delete(`/assignments/${del._id}`);
      toast.success(t('common.deleted', 'Deleted'));
      setDel(null);
      list.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="fade-in space-y-5">
      <PageHeader title={t('nav.assignments')} subtitle={t('mod.asg.sub')} actions={tab === 'list' && <button type="button" className="btn btn-primary" onClick={() => setForm('new')}><Plus className="h-4 w-4" /> {t('mod.asg.add')}</button>} />
      <div className="flex gap-2">
        {['list', 'report'].map((k) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cx('rounded-full px-4 py-1.5 text-sm font-medium', tab === k ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-orange-50')}>
            {k === 'list' ? t('nav.assignments') : t('mod.asg.report')}
          </button>
        ))}
      </div>
      {tab === 'report' ? <Report /> : (
        <Card bodyClass="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder={t('mod.search')} value={list.q} onChange={(e) => list.setQ(e.target.value)} />
            </div>
            <div className="w-full sm:w-52"><BatchSelect includeAll value={list.filters.batch} onChange={(v) => list.setFilter('batch', v)} /></div>
            <div className="w-full sm:w-40"><Select value={list.filters.status || ''} onChange={(v) => list.setFilter('status', v)} placeholder={`${t('mod.status')}: ${t('mod.all')}`} options={['draft', 'published', 'closed'].map((s) => ({ value: s, label: t(`enums.status.${s}`) }))} /></div>
          </div>
          {list.loading && !list.rows.length ? <div className="flex justify-center py-12"><Spinner className="h-7 w-7 text-brand-600" /></div> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : (
            <ul className="divide-y divide-slate-100">
              {list.rows.map((r) => (
                <li key={r._id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <button type="button" className="text-left font-semibold text-slate-900 hover:text-brand-700" onClick={() => setSubs(r._id)}>{r.title}</button>
                    <p className="text-xs text-slate-500">{r.batch?.name}{r.students?.length ? ` · ${r.students.length} ${t('mod.asg.targets').toLowerCase()}` : ''} · {t('mod.asg.due')}: {fmtDateTime(r.dueAt)}{r.createdBy?.name ? ` · ${r.createdBy.name}` : ''}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge tone="blue">{t('mod.asg.submitted')}: {r.stats.submitted}/{r.stats.targets}</Badge>
                    {r.stats.pending > 0 && <Badge tone="amber">{t('mod.asg.pending')}: {r.stats.pending}</Badge>}
                    {r.stats.late > 0 && <Badge tone="red">{t('mod.asg.late')}: {r.stats.late}</Badge>}
                    <EnumBadge value={r.status} />
                  </div>
                  <div className="flex gap-1">
                    <button type="button" className="icon-btn hover:text-brand-700" title={t('mod.asg.submissions')} onClick={() => setSubs(r._id)}><ClipboardCheck className="h-4 w-4" /></button>
                    <button type="button" className="icon-btn hover:text-brand-700" title={t('mod.edit')} onClick={() => setForm(r)}><Pencil className="h-4 w-4" /></button>
                    <button type="button" className="icon-btn hover:text-red-600" title={t('mod.delete')} onClick={() => setDel(r)}><Trash2 className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
        </Card>
      )}
      {form && <AssignmentForm row={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); list.reload(); }} />}
      {subs && <Submissions id={subs} onClose={() => { setSubs(null); list.reload(); }} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} title={t('mod.delete')} message={t('mod.asg.deleteQ')} />
    </div>
  );
}
