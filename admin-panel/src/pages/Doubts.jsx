import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircleQuestion, Paperclip, RotateCcw, Search, Send, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg, fileUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Badge, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/ui/Pagination';
import { cx, fmtDateTime, loc } from '../utils/format';

const TONE = { open: 'amber', answered: 'green', closed: 'slate' };
const FILTERS = [
  { key: 'open', q: { status: 'open' } },
  { key: 'answered', q: { status: 'answered' } },
  { key: 'closed', q: { status: 'closed' } },
  { key: 'mine', q: { assigned: 'me' } },
  { key: 'unassigned', q: { assigned: 'none', status: 'open' } },
  { key: 'all', q: {} },
];

/** Student doubts: list on the left, conversation + reply on the right. Teachers see their batches; admins see all and assign. */
export default function Doubts() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { isAdmin } = useAuth();
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState({ rows: [], meta: null, loading: true });
  const [summary, setSummary] = useState(null);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    setList((s) => ({ ...s, loading: true }));
    try {
      const params = { ...FILTERS.find((f) => f.key === filter).q, page, limit: 20, ...(q.trim() ? { q: q.trim() } : {}) };
      const [r, s] = await Promise.all([api.get('/doubts', { params }), api.get('/doubts/summary')]);
      setList({ rows: r.data.data, meta: r.data.meta, loading: false });
      setSummary(s.data.data);
    } catch (e) {
      toast.error(errMsg(e));
      setList((s) => ({ ...s, loading: false }));
    }
  }, [filter, page, q]);

  useEffect(() => {
    const h = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(h);
  }, [load, q]);

  return (
    <div className="fade-in">
      <PageHeader
        title={<span className="flex items-center gap-2"><MessageCircleQuestion className="h-6 w-6 text-brand-700" /> {t('nav.doubts')}</span>}
        subtitle={summary ? t('plus.doubts.summary', { open: summary.open || 0, unread: summary.unread || 0, mine: summary.assignedToMe || 0 }) : t('plus.doubts.sub')}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" onClick={() => { setFilter(f.key); setPage(1); }} className={cx('rounded-full px-3 py-1.5 text-sm font-semibold ring-1', filter === f.key ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-orange-50')}>
            {t(`plus.doubts.${f.key}`)}{f.key === 'open' && summary?.open ? ` (${summary.open})` : ''}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder={t('plus.doubts.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="card overflow-hidden">
          {list.loading && !list.rows.length ? (
            <div className="flex justify-center p-8"><Spinner /></div>
          ) : !list.rows.length ? (
            <EmptyState title={t('plus.doubts.empty')} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {list.rows.map((d) => (
                <li key={d._id}>
                  <button type="button" onClick={() => setOpenId(d._id)} className={cx('w-full px-4 py-3 text-left hover:bg-orange-50', openId === d._id && 'bg-orange-50')}>
                    <div className="flex items-start gap-2">
                      <p className={cx('min-w-0 flex-1 truncate text-sm', d.unreadForStaff && d.status === 'open' ? 'font-bold text-slate-900' : 'font-medium text-slate-800')}>{d.title}</p>
                      {d.unreadForStaff && d.status === 'open' && <Badge tone="red">{t('plus.doubts.unread')}</Badge>}
                      <Badge tone={TONE[d.status]}>{t(`enums.doubtStatus.${d.status}`)}</Badge>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{d.lastMessage?.text}</p>
                    <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-slate-400">
                      <span>{d.student?.name}</span>
                      {d.batch && <span>· {d.batch.name}</span>}
                      {d.subject && <span>· {loc(d.subject.name, lang)}</span>}
                      <span>· {fmtDateTime(d.lastActivityAt)}</span>
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.meta && <Pagination meta={list.meta} onPage={setPage} onLimit={() => {}} limits={[20]} />}
        </div>
        {openId ? <Thread key={openId} id={openId} isAdmin={isAdmin} onChanged={load} onClose={() => setOpenId(null)} /> : <div className="card hidden items-center justify-center p-10 text-sm text-slate-400 lg:flex">{t('plus.doubts.pick')}</div>}
      </div>
    </div>
  );
}

function Thread({ id, isAdmin, onChanged, onClose }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [d, setD] = useState(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [teachers, setTeachers] = useState([]);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setD((await api.get(`/doubts/${id}`)).data.data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!isAdmin) return;
    api.get('/staff', { params: { status: 'active', limit: 100 } }).then((r) => setTeachers(r.data.data)).catch(() => setTeachers([]));
  }, [isAdmin]);

  const send = async (close) => {
    if (!text.trim() && !files.length) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('text', text.trim());
      if (close) fd.append('close', 'true');
      files.forEach((f) => fd.append('files', f));
      await api.post(`/doubts/${id}/reply`, fd);
      toast.success(t('plus.doubts.sent'));
      setText('');
      setFiles([]);
      await load();
      onChanged();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const update = async (body) => {
    try {
      await api.put(`/doubts/${id}`, body);
      await load();
      onChanged();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (!d) return <div className="card flex justify-center p-10"><Spinner /></div>;
  return (
    <Card
      title={<span className="line-clamp-2">{d.title}</span>}
      action={<button type="button" className="icon-btn lg:hidden" onClick={onClose}><X className="h-4 w-4" /></button>}
      bodyClass="p-0"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
        <Badge tone={TONE[d.status]}>{t(`enums.doubtStatus.${d.status}`)}</Badge>
        <span>{t('plus.doubts.student')}: <b className="text-slate-700">{d.student?.name}</b> {d.student?.rollNo}</span>
        {d.batch && <span>{t('plus.doubts.batch')}: {d.batch.name}</span>}
        {d.subject && <span>{t('plus.doubts.subject')}: {loc(d.subject.name, lang)}</span>}
        <span>{t('plus.doubts.assigned')}: {d.assignedTo?.name || t('plus.doubts.nobody')}</span>
      </div>
      {isAdmin && (
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2">
          <span className="text-xs font-semibold text-slate-500">{t('plus.doubts.assign')}</span>
          <select className="input h-8 max-w-xs py-0 text-sm" value={d.assignedTo?._id || ''} onChange={(e) => update({ assignedTo: e.target.value || null })}>
            <option value="">{t('plus.doubts.nobody')}</option>
            {teachers.map((s) => <option key={s._id} value={s._id}>{s.name} ({s.role})</option>)}
          </select>
        </div>
      )}
      <ul className="max-h-[52vh] space-y-3 overflow-y-auto bg-slate-50/60 px-4 py-4">
        {d.messages.map((m) => {
          const staff = m.role !== 'student';
          return (
            <li key={m._id} className={cx('flex', staff ? 'justify-end' : 'justify-start')}>
              <div className={cx('max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm', staff ? 'bg-brand-700 text-white' : 'bg-white text-slate-800 ring-1 ring-slate-200')}>
                <p className={cx('mb-0.5 text-[11px] font-semibold', staff ? 'text-orange-100' : 'text-slate-400')}>{m.by?.name || (staff ? t('plus.doubts.you') : t('plus.doubts.stu'))} · {fmtDateTime(m.at)}</p>
                {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                {(m.files || []).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {m.files.map((f) => (
                      /^image\//.test(f.mime || '') ? (
                        <a key={f.url} href={fileUrl(f.url)} target="_blank" rel="noreferrer"><img src={fileUrl(f.url)} alt={f.name} className="h-24 w-24 rounded-lg object-cover ring-1 ring-white/40" /></a>
                      ) : (
                        <a key={f.url} href={fileUrl(f.url)} target="_blank" rel="noreferrer" className={cx('rounded-lg px-2 py-1 text-xs underline', staff ? 'bg-white/15' : 'bg-slate-100')}>{f.name || 'file'}</a>
                      )
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="space-y-2 border-t border-slate-100 p-4">
        <textarea className="input" rows={3} maxLength={5000} placeholder={t('plus.doubts.replyPh')} value={text} onChange={(e) => setText(e.target.value)} />
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <span key={i} className="flex items-center gap-1 rounded-full bg-orange-50 px-2 py-1 text-xs text-slate-700">{f.name}<button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button></span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" hidden multiple accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={(e) => { setFiles([...files, ...Array.from(e.target.files || [])].slice(0, 3)); e.target.value = ''; }} />
          <button type="button" className="btn btn-outline" onClick={() => fileRef.current?.click()} disabled={files.length >= 3}><Paperclip className="h-4 w-4" /> {t('plus.doubts.attach')}</button>
          {d.status === 'closed' ? (
            <button type="button" className="btn btn-outline" onClick={() => update({ status: 'open' })}><RotateCcw className="h-4 w-4" /> {t('plus.doubts.markOpen')}</button>
          ) : (
            <button type="button" className="btn btn-outline" onClick={() => update({ status: 'closed' })}>{t('plus.doubts.markClosed')}</button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn btn-outline" disabled={busy || (!text.trim() && !files.length)} onClick={() => send(true)}>{t('plus.doubts.sendClose')}</button>
            <button type="button" className="btn btn-primary" disabled={busy || (!text.trim() && !files.length)} onClick={() => send(false)}>{busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} {t('plus.doubts.send')}</button>
          </div>
        </div>
      </div>
    </Card>
  );
}
