import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, BookOpen, CalendarRange, ClipboardList, Eye, EyeOff, FileText, FileUp, FolderOpen, GraduationCap, Image as ImageIcon, Layers, Map as MapIcon, Pencil, Plus, RefreshCw, Save, Trash2, Upload, Users, Video, Crop,
} from 'lucide-react';
import ImageCropper from '../components/form/ImageCropper';
import { useCrumb } from '../components/layout/Breadcrumbs';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg, fileUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal, { ConfirmDialog } from '../components/ui/Modal';
import { Badge, Card, EmptyState, EnumBadge, PageHeader, PageLoader, Spinner } from '../components/ui';
import ImportPaperModal from '../components/ImportPaperModal';
import { cx, fmtDate, loc } from '../utils/format';

const DOC_TABS = [
  { kind: 'syllabus', icon: BookOpen },
  { kind: 'roadmap', icon: MapIcon },
  { kind: 'exam_pattern', icon: ClipboardList },
  { kind: 'course', icon: GraduationCap },
  { kind: 'other', icon: FolderOpen },
];
const DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt';
const isImage = (u) => /\.(png|jpe?g|webp|gif)$/i.test(u || '');

const upload = async (file, onProgress) => {
  const body = new FormData();
  body.append('file', file);
  const res = await api.post('/uploads', body, { timeout: 0, onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)) });
  return res.data.data; // { url, name, size }
};

/* ---------- Banner + course details ---------- */

function BatchInfo({ batch, onSaved }) {
  const { t } = useTranslation();
  const [v, setV] = useState({ examName: batch.examName || '', courseDetails: batch.courseDetails || '', banner: batch.banner || '' });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const input = useRef(null);
  const dirty = v.examName !== (batch.examName || '') || v.courseDetails !== (batch.courseDetails || '');

  const save = async (patch) => {
    setBusy(true);
    try {
      const r = await api.put(`/batches/${batch._id}`, patch);
      onSaved(r.data.data);
      toast.success(t('common.saved'));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const [cropSource, setCropSource] = useState(null);
  const pickBanner = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error(t('bat.imageOnly'));
    setCropSource(file); // crop / fit to the app's 2:1 cover frame first
  };
  const uploadBanner = async (file) => {
    setBusy(true);
    setProgress(0);
    try {
      const up = await upload(file, setProgress);
      setV((x) => ({ ...x, banner: up.url }));
      await save({ banner: up.url });
    } catch (err) {
      toast.error(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Card title={t('bat.banner')} className="lg:col-span-2">
        <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-brand-700 to-orange-500" style={{ aspectRatio: '2 / 1' }}>
          {v.banner ? <img src={fileUrl(v.banner)} alt="" className="h-full w-full object-cover" /> : (
            <div className="flex h-full flex-col items-center justify-center gap-1 text-white/90">
              <ImageIcon className="h-8 w-8" />
              <span className="text-sm">{t('bat.noBanner')}</span>
            </div>
          )}
          {busy && <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white"><Spinner /> <span className="ml-2 text-sm">{progress ? `${progress}%` : ''}</span></div>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => input.current?.click()} disabled={busy}>
            {v.banner ? <RefreshCw className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />} {v.banner ? t('bat.replaceBanner') : t('bat.uploadBanner')}
          </button>
          {v.banner && (
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setCropSource(fileUrl(v.banner))}>
              <Crop className="h-3.5 w-3.5" /> {t('plus.crop.adjust')}
            </button>
          )}
          {v.banner && (
            <button type="button" className="btn btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => { setV((x) => ({ ...x, banner: '' })); save({ banner: '' }); }}>
              <Trash2 className="h-3.5 w-3.5" /> {t('bat.removeBanner')}
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500">{t('bat.bannerHint')}</p>
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={pickBanner} />
        <ImageCropper
          open={!!cropSource}
          source={cropSource}
          presets={['banner']}
          title={t('bat.banner')}
          onCancel={() => setCropSource(null)}
          onSkip={() => { const f0 = cropSource; setCropSource(null); uploadBanner(f0); }}
          onDone={(file) => { setCropSource(null); uploadBanner(file); }}
        />
      </Card>
      <Card title={t('bat.courseDetails')} className="lg:col-span-3">
        <label className="label" htmlFor="bs-exam">{t('bat.examName')}</label>
        <input id="bs-exam" className="input mb-3" placeholder="GPSC PSI 2026" value={v.examName} onChange={(e) => setV((x) => ({ ...x, examName: e.target.value }))} />
        <label className="label" htmlFor="bs-course">{t('bat.courseDetails')}</label>
        <textarea id="bs-course" className="input" rows={7} placeholder={t('bat.coursePlaceholder')} value={v.courseDetails} onChange={(e) => setV((x) => ({ ...x, courseDetails: e.target.value }))} />
        <div className="mt-3 flex justify-end">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !dirty} onClick={() => save({ examName: v.examName, courseDetails: v.courseDetails })}>
            <Save className="h-3.5 w-3.5" /> {t('common.save')}
          </button>
        </div>
      </Card>
    </div>
  );
}

/* ---------- Document manager (syllabus / roadmap / exam pattern / course / other) ---------- */

function DocForm({ open, onClose, batchId, kind, doc, sections, onSaved }) {
  const { t } = useTranslation();
  const [v, setV] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const input = useRef(null);

  useEffect(() => {
    if (open) setV({ title: doc?.title || '', section: doc?.section || '', description: doc?.description || '', url: doc?.url || '', fileName: doc?.fileName || '', order: doc?.order ?? 0, isPublished: doc?.isPublished !== false, files: [] });
  }, [open, doc]);

  if (!open || !v) return null;
  const isNew = !doc?._id;
  const set = (p) => setV((x) => ({ ...x, ...p }));

  const pick = (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    if (isNew) set({ files, title: v.title || (files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : '') });
    else set({ files: files.slice(0, 1) });
  };

  const submit = async () => {
    if (isNew && !v.files.length) return toast.error(t('bat.needFile'));
    if (isNew && v.files.length === 1 && !v.title.trim()) return toast.error(t('bat.needTitle'));
    if (!isNew && !v.title.trim()) return toast.error(t('bat.needTitle'));
    setBusy(true);
    try {
      const base = { batch: batchId, kind, section: v.section.trim(), description: v.description, order: Number(v.order) || 0, isPublished: v.isPublished };
      if (isNew) {
        // several files at once = one document each (title from the file name unless only one file)
        for (let i = 0; i < v.files.length; i += 1) {
          const f = v.files[i];
          setProgress(0);
          const up = await upload(f, setProgress);
          await api.post('/batch-documents', { ...base, title: v.files.length === 1 ? v.title.trim() : f.name.replace(/\.[^.]+$/, ''), url: up.url, fileName: up.name, order: base.order + i });
        }
        toast.success(t('bat.added', { count: v.files.length }));
      } else {
        let file = { url: v.url, fileName: v.fileName };
        if (v.files.length) {
          const up = await upload(v.files[0], setProgress);
          file = { url: up.url, fileName: up.name };
        }
        await api.put(`/batch-documents/${doc._id}`, { ...base, title: v.title.trim(), ...file });
        toast.success(t('common.saved'));
      }
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={isNew ? t('bat.addDoc', { kind: t(`bat.kind_${kind}`) }) : t('bat.editDoc')}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} {busy && progress ? `${progress}%` : t('common.save')}</button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <p className="label">{isNew ? t('bat.files') : t('bat.file')}</p>
          <button type="button" onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed border-slate-200 px-4 py-4 text-center hover:border-brand-300 hover:bg-orange-50/40">
            <FileUp className="h-6 w-6 text-brand-600" />
            <span className="text-sm font-medium text-slate-700">{isNew ? t('bat.pickFiles') : v.files.length ? t('bat.willReplace') : t('bat.pickReplace')}</span>
            <span className="text-xs text-slate-400">PDF · JPG · PNG · WEBP · Word · PowerPoint · Excel</span>
          </button>
          <input ref={input} type="file" accept={DOC_ACCEPT} multiple={isNew} className="hidden" onChange={pick} />
          {v.files.length > 0 && <ul className="mt-2 space-y-1 text-sm text-slate-600">{v.files.map((f, i) => <li key={i} className="truncate rounded bg-slate-50 px-2 py-1">{f.name}</li>)}</ul>}
          {!isNew && !v.files.length && v.url && (
            <a href={fileUrl(v.url)} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><Eye className="h-3.5 w-3.5" /> {v.fileName || t('bat.currentFile')}</a>
          )}
        </div>
        {(!isNew || v.files.length <= 1) && (
          <div>
            <label className="label" htmlFor="doc-title">{t('bat.docTitle')} *</label>
            <input id="doc-title" className="input" value={v.title} onChange={(e) => set({ title: e.target.value })} />
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="doc-section">{t('bat.section')}</label>
            <input id="doc-section" className="input" list="doc-sections" placeholder={t(`bat.sectionHint_${kind}`, { defaultValue: t('bat.sectionHint') })} value={v.section} onChange={(e) => set({ section: e.target.value })} />
            <datalist id="doc-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <div>
            <label className="label" htmlFor="doc-order">{t('bat.order')}</label>
            <input id="doc-order" type="number" className="input" value={v.order} onChange={(e) => set({ order: e.target.value })} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="doc-desc">{t('bat.docDesc')}</label>
          <textarea id="doc-desc" className="input" rows={2} value={v.description} onChange={(e) => set({ description: e.target.value })} />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={v.isPublished} onChange={(e) => set({ isPublished: e.target.checked })} /> {t('bat.visible')}</label>
      </div>
    </Modal>
  );
}

function DocManager({ batchId, kind, onChange }) {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [rows, setRows] = useState(null);
  const [form, setForm] = useState(null); // { doc } ; doc undefined = new
  const [del, setDel] = useState(null);
  const replaceInput = useRef(null);
  const [replacing, setReplacing] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/batch-documents', { params: { batch: batchId, kind, limit: 200 } });
      setRows(r.data.data);
    } catch (e) {
      toast.error(errMsg(e));
      setRows([]);
    }
  }, [batchId, kind]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);
  const changed = () => { load(); onChange?.(); };

  const sections = useMemo(() => [...new Set((rows || []).map((d) => d.section).filter(Boolean))], [rows]);
  const groups = useMemo(() => {
    const m = new Map();
    (rows || []).forEach((d) => {
      const k = d.section || '';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(d);
    });
    return [...m.entries()];
  }, [rows]);

  const togglePublish = async (d) => {
    try {
      await api.put(`/batch-documents/${d._id}`, { isPublished: d.isPublished === false });
      changed();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const quickReplace = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const d = replacing;
    if (!file || !d) return;
    const tid = toast.loading(t('bat.uploading'));
    try {
      const up = await upload(file);
      await api.put(`/batch-documents/${d._id}`, { url: up.url, fileName: up.name });
      toast.success(t('bat.replaced'), { id: tid });
      changed();
    } catch (err) {
      toast.error(errMsg(err), { id: tid });
    } finally {
      setReplacing(null);
    }
  };
  const remove = async () => {
    try {
      await api.delete(`/batch-documents/${del._id}`);
      toast.success(t('common.deleted'));
      changed();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setDel(null);
  };

  const label = t(`bat.kind_${kind}`);
  if (!rows) return <PageLoader />;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-500">{t(`bat.kindHelp_${kind}`)}</p>
        <button type="button" className="btn btn-primary btn-sm ml-auto" onClick={() => setForm({})}><Plus className="h-3.5 w-3.5" /> {t('bat.addDoc', { kind: label })}</button>
      </div>
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState
            title={t('bat.emptyTitle', { kind: label })}
            description={t('bat.emptyDesc')}
            action={<button type="button" className="btn btn-primary" onClick={() => setForm({})}><Plus className="h-4 w-4" /> {t('bat.addDoc', { kind: label })}</button>}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(([section, docs]) => (
            <div key={section || '_'} className="card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-sm font-semibold text-slate-700">
                <Layers className="h-4 w-4 text-brand-600" /> {section || t('bat.general')} <span className="font-normal text-slate-400">· {docs.length}</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {docs.map((d) => (
                  <li key={d._id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                    <a href={fileUrl(d.url)} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3">
                      {isImage(d.url) ? <img src={fileUrl(d.url)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" /> : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-brand-700"><FileText className="h-5 w-5" /></span>}
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-slate-900 hover:text-brand-700">{d.title}</span>
                        <span className="block truncate text-xs text-slate-500">{d.fileName || d.url} · {fmtDate(d.updatedAt)}</span>
                        {d.description && <span className="block truncate text-xs text-slate-400">{d.description}</span>}
                      </span>
                    </a>
                    <div className="flex shrink-0 items-center gap-1">
                      {d.isPublished === false && <Badge tone="slate">{t('bat.hidden')}</Badge>}
                      <a className="icon-btn hover:text-brand-700" href={fileUrl(d.url)} target="_blank" rel="noreferrer" title={t('bat.view')}><Eye className="h-4 w-4" /></a>
                      <button type="button" className="icon-btn hover:text-brand-700" title={t('bat.replace')} onClick={() => { setReplacing(d); replaceInput.current?.click(); }}><RefreshCw className="h-4 w-4" /></button>
                      <button type="button" className="icon-btn hover:text-brand-700" title={d.isPublished === false ? t('bat.show') : t('bat.hide')} onClick={() => togglePublish(d)}>{d.isPublished === false ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button>
                      <button type="button" className="icon-btn hover:text-brand-700" title={t('common.edit')} onClick={() => setForm({ doc: d })}><Pencil className="h-4 w-4" /></button>
                      {isAdmin && <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-600" title={t('common.delete')} onClick={() => setDel(d)}><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <input ref={replaceInput} type="file" accept={DOC_ACCEPT} className="hidden" onChange={quickReplace} />
      <DocForm open={Boolean(form)} onClose={() => setForm(null)} batchId={batchId} kind={kind} doc={form?.doc} sections={sections} onSaved={changed} />
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={remove} message={t('common.confirmDeleteMsg', { name: del?.title || '' })} />
    </div>
  );
}

/* ---------- Overview: everything already linked to this batch ---------- */

function Overview({ data, onTab }) {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const [importOpen, setImportOpen] = useState(false);
  const lang = i18n.language;
  const sum = (o) => Object.values(o || {}).reduce((n, x) => n + x, 0);
  const tiles = [
    { icon: Users, label: t('bat.students'), value: data.students, to: '/students' },
    { icon: ClipboardList, label: t('bat.tests'), value: data.tests.length, to: '/tests' },
    { icon: FileText, label: t('bat.materials'), value: sum(data.materials), to: '/materials' },
    { icon: CalendarRange, label: t('bat.roadmapQuarters'), value: data.quarters, to: '/roadmap' },
    { icon: Video, label: t('bat.liveClasses'), value: data.liveClasses, to: '/live' },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((x) => (
          <button key={x.label} type="button" onClick={() => nav(x.to)} className="card flex items-center gap-3 p-4 text-left hover:ring-1 hover:ring-brand-200">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-brand-700"><x.icon className="h-5 w-5" /></span>
            <span><span className="block text-2xl font-bold text-slate-900">{x.value}</span><span className="text-xs text-slate-500">{x.label}</span></span>
          </button>
        ))}
      </div>

      <Card title={t('bat.documents')}>
        <div className="grid gap-2 sm:grid-cols-5">
          {DOC_TABS.map(({ kind, icon: Icon }) => {
            const n = data.documents[kind] || 0;
            return (
              <button key={kind} type="button" onClick={() => onTab(kind)} className={cx('flex items-center gap-2 rounded-xl border px-3 py-3 text-left text-sm', n ? 'border-emerald-200 bg-emerald-50/50' : 'border-dashed border-amber-300 bg-amber-50/40')}>
                <Icon className={cx('h-4 w-4 shrink-0', n ? 'text-emerald-600' : 'text-amber-600')} />
                <span className="min-w-0 flex-1"><span className="block font-medium text-slate-800">{t(`bat.kind_${kind}`)}</span><span className={cx('text-xs', n ? 'text-emerald-700' : 'text-amber-700')}>{n ? t('bat.nFiles', { count: n }) : t('bat.notAdded')}</span></span>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title={t('bat.batchTests')}
          action={
            <div className="flex gap-1">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setImportOpen(true)}><FileUp className="h-3.5 w-3.5" /> {t('imp.button')}</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => nav('/tests/new')}><Plus className="h-3.5 w-3.5" /> {t('syl.newTest')}</button>
            </div>
          }
        >
          {data.tests.length === 0 ? <p className="py-4 text-center text-sm text-slate-500">{t('bat.noTests')}</p> : (
            <ul className="divide-y divide-slate-100">
              {data.tests.map((x) => (
                <li key={x._id} className="flex items-center gap-2 py-2 text-sm">
                  <button type="button" className="min-w-0 flex-1 truncate text-left font-medium text-slate-800 hover:text-brand-700" onClick={() => nav(`/tests/${x._id}/edit`)}>{loc(x.title, lang)}</button>
                  <Badge tone="violet">{t(`enums.testType.${x.type}`)}</Badge>
                  <EnumBadge value={x.status} />
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-slate-500">{t('bat.testsHint')}</p>
        </Card>
        <Card title={t('bat.contentOfBatch')}>
          <ul className="space-y-2 text-sm text-slate-700">
            <li className="flex justify-between"><span>{t('bat.materials')}</span><span className="text-slate-500">{Object.entries(data.materials).map(([k, n]) => `${t(`enums.materialType.${k}`, { defaultValue: k })}: ${n}`).join(' · ') || '0'}</span></li>
            <li className="flex justify-between"><span>{t('bat.structuredSyllabus')}</span><span className="text-slate-500">{data.syllabi.map((s) => loc(s.name, lang)).join(', ') || '—'}</span></li>
          </ul>
          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
            {t('bat.sharedNote', { tests: data.shared.tests, materials: data.shared.materials, quarters: data.shared.quarters, syllabi: data.shared.syllabi })}
          </div>
        </Card>
      </div>
      <ImportPaperModal open={importOpen} onClose={() => setImportOpen(false)} defaultBatch={data.batch._id} />
    </div>
  );
}

export default function BatchSetup() {
  const { id } = useParams();
  const { t } = useTranslation();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/batches/${id}/overview`);
      setData(r.data.data);
    } catch (e) {
      toast.error(errMsg(e));
      nav('/batches');
    }
  }, [id, nav]);
  useEffect(() => {
    load();
  }, [load]);
  useCrumb(data?.batch?.name); // breadcrumb: Dashboard › Academics › Batches › <batch name>

  if (!data) return <PageLoader />;
  const b = data.batch;
  const tabs = [{ kind: 'overview', icon: Layers }, { kind: 'info', icon: ImageIcon }, ...DOC_TABS];

  return (
    <div className="fade-in">
      <PageHeader
        back={<button type="button" className="mb-1 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700" onClick={() => nav('/batches')}><ArrowLeft className="h-4 w-4" /> {t('nav.batches')}</button>}
        title={b.name}
        subtitle={[b.examName, b.code, b.startDate ? `${fmtDate(b.startDate)} – ${fmtDate(b.endDate)}` : ''].filter(Boolean).join(' · ') || t('bat.setupSub')}
        actions={<EnumBadge value={b.status} />}
      />
      {b.banner && <img src={fileUrl(b.banner)} alt="" className="mb-4 h-36 w-full rounded-2xl object-cover sm:h-48" />}
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 ring-1 ring-orange-100">
        {tabs.map(({ kind, icon: Icon }) => (
          <button key={kind} type="button" onClick={() => setTab(kind)} className={cx('flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium', tab === kind ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-orange-50')}>
            <Icon className="h-4 w-4" /> {kind === 'overview' ? t('bat.overview') : kind === 'info' ? t('bat.bannerCourse') : t(`bat.kind_${kind}`)}
            {DOC_TABS.some((d) => d.kind === kind) && <span className={cx('rounded-full px-1.5 text-xs', tab === kind ? 'bg-white/20' : 'bg-slate-100')}>{data.documents[kind] || 0}</span>}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview data={data} onTab={setTab} />}
      {tab === 'info' && <BatchInfo batch={b} onSaved={(nb) => setData((d) => ({ ...d, batch: nb }))} />}
      {DOC_TABS.some((d) => d.kind === tab) && <DocManager key={tab} batchId={id} kind={tab} onChange={load} />}
    </div>
  );
}
