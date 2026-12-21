import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { AlertTriangle, BookCopy, CheckCircle2, FileText, History, PackagePlus, Pencil, Plus, Search, Trash2, Undo2, XCircle } from 'lucide-react';
import api, { errMsg, fileUrl } from '../api/client';
import useList from '../hooks/useList';
import { useAuth } from '../context/AuthContext';
import { Badge, Card, EmptyState, PageHeader, Spinner, StatCard } from '../components/ui';
import Modal from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import ExportMenu from '../components/ui/ExportMenu';
import { Select, useRelationOptions } from '../components/form/FormFields';
import { fetchAll } from '../utils/exporter';
import { cx, fmtDate, fmtDateTime, fmtMoney, loc, toDateInput } from '../utils/format';
import { BatchSelect } from './Attendance';

const TABS = ['overview', 'items', 'purchases', 'issue', 'history', 'student', 'reports', 'ledger', 'digital'];
const TYPES = ['book', 'printed_notes', 'study_material', 'other'];
const STATE_TONE = { pending: 'red', partial: 'amber', issued: 'green', returned: 'slate' };
const ISSUE_TONE = { issued: 'green', partially_returned: 'amber', returned: 'slate', cancelled: 'red' };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/* ---------- small shared pieces ---------- */
const Th = ({ cols }) => (
  <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
    <tr>{cols.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2">{h}</th>)}</tr>
  </thead>
);
const Loading = () => <div className="flex justify-center py-12"><Spinner className="h-7 w-7 text-brand-600" /></div>;
const Field = ({ label, hint, children, span }) => (
  <label className={cx('block', span && 'sm:col-span-2')}>
    <span className="label">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
  </label>
);
const SearchBox = ({ value, onChange, placeholder }) => (
  <div className="relative min-w-0 flex-1 sm:max-w-xs">
    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    <input className="input pl-9" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
  </div>
);
const StateBadge = ({ s }) => {
  const { t } = useTranslation();
  return <Badge tone={STATE_TONE[s]}>{t(`enums.bookState.${s}`)}</Badge>;
};

/** asks for a quantity and/or reason, then calls onSubmit(values) */
function PromptModal({ open, onClose, title, hint, fields, onSubmit, danger }) {
  const { t } = useTranslation();
  const [v, setV] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setV(Object.fromEntries(fields.map((f) => [f.name, f.default ?? ''])));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(v);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<><button className="btn btn-outline" onClick={onClose}>{t('mod.cancel')}</button><button className={cx('btn', danger ? 'btn-danger' : 'btn-primary')} disabled={busy} onClick={submit}>{busy && <Spinner className="h-4 w-4" />}{t('books.confirmBtn')}</button></>}>
      {hint && <p className="mb-3 text-sm text-slate-500">{hint}</p>}
      <div className="space-y-3">
        {fields.map((f) => (
          <Field key={f.name} label={f.label}>
            {f.options ? <Select value={v[f.name]} onChange={(x) => setV((s) => ({ ...s, [f.name]: x }))} options={f.options} placeholder={null} />
              : f.type === 'textarea' ? <textarea className="input" rows={2} value={v[f.name] || ''} onChange={(e) => setV((s) => ({ ...s, [f.name]: e.target.value }))} />
              : <input className="input" type={f.type || 'text'} value={v[f.name] ?? ''} onChange={(e) => setV((s) => ({ ...s, [f.name]: e.target.value }))} />}
          </Field>
        ))}
      </div>
    </Modal>
  );
}

/* ======================================================================
 * OVERVIEW
 * ==================================================================== */
function Overview({ go }) {
  const { t } = useTranslation();
  const [s, setS] = useState(null);
  const [low, setLow] = useState([]);
  useEffect(() => {
    api.get('/books/summary').then((r) => setS(r.data.data)).catch((e) => toast.error(errMsg(e)));
    api.get('/books/items', { params: { lowStock: 1, limit: 20 } }).then((r) => setLow(r.data.data)).catch(() => {});
  }, []);
  if (!s) return <Loading />;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={BookCopy} label={t('books.s.items')} value={s.items} hint={`${s.inStock} ${t('books.copies')}`} />
        <StatCard icon={PackagePlus} label={t('books.s.stockValue')} value={fmtMoney(s.stockValue)} tone="green" hint={`${t('books.s.purchasesMonth')}: ${fmtMoney(s.purchaseAmountThisMonth)}`} />
        <StatCard icon={CheckCircle2} label={t('books.s.issuedMonth')} value={s.issuedThisMonth} tone="blue" hint={`${s.studentsThisMonth} ${t('books.s.studentsMonth').toLowerCase()}`} />
        <StatCard icon={AlertTriangle} label={t('books.s.lowStock')} value={s.lowStock} tone="amber" hint={`${t('books.s.unacked')}: ${s.slipsNotAcknowledged}`} />
      </div>
      <Card title={t('books.s.lowStock')} bodyClass="p-0">
        {!low.length ? <EmptyState title={t('mod.noData')} /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><Th cols={[t('books.code'), t('books.title'), t('books.stock'), t('books.lowStockAt')]} />
            <tbody className="divide-y divide-slate-100">{low.map((i) => (
              <tr key={i._id} className="cursor-pointer hover:bg-orange-50/40" onClick={() => go('items')}><td className="px-3 py-2 font-mono text-xs">{i.code}</td><td className="px-3 py-2 font-medium">{i.title}</td><td className="px-3 py-2 font-bold text-red-600">{i.stock}</td><td className="px-3 py-2 text-slate-500">{i.lowStockAt}</td></tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}

/* ======================================================================
 * INVENTORY
 * ==================================================================== */
function ItemForm({ open, onClose, row, onSaved }) {
  const { t, i18n } = useTranslation();
  const subjects = useRelationOptions('/subjects', { limit: 200 });
  const batches = useRelationOptions('/batches', { limit: 200 });
  const [cats, setCats] = useState([]);
  const [v, setV] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    api.get('/books/categories').then((r) => setCats(r.data.data)).catch(() => {});
    setV({
      code: row?.code || '', title: row?.title || '', type: row?.type || 'book', category: row?.category || '', subject: row?.subject?._id || row?.subject || '',
      batches: (row?.batches || []).map((b) => b._id || b), author: row?.author || '', publisher: row?.publisher || '', edition: row?.edition || '', language: row?.language || '',
      price: row?.price ?? 0, perStudent: row?.perStudent ?? 1, lowStockAt: row?.lowStockAt ?? 5, status: row?.status || 'active', notes: row?.notes || '', openingStock: '',
    });
  }, [open, row]);
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));
  const save = async () => {
    if (!v.title.trim()) return toast.error(`${t('books.title')} *`);
    setBusy(true);
    try {
      const body = { ...v, price: Number(v.price || 0), perStudent: Number(v.perStudent || 1), lowStockAt: Number(v.lowStockAt || 0) };
      if (row) delete body.openingStock;
      if (row) await api.put(`/books/items/${row._id}`, body);
      else await api.post('/books/items', body);
      toast.success(t('books.saved'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={row ? t('books.edit') : t('books.add')} size="lg" footer={<><button className="btn btn-outline" onClick={onClose}>{t('mod.cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy && <Spinner className="h-4 w-4" />}{t('mod.save')}</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`${t('books.title')} *`} span><input className="input" value={v.title || ''} onChange={set('title')} /></Field>
        <Field label={t('books.code')} hint={!row && t('books.codeHint')}><input className="input font-mono" value={v.code || ''} onChange={set('code')} /></Field>
        <Field label={t('books.type')}><Select value={v.type} onChange={set('type')} placeholder={null} options={TYPES.map((x) => ({ value: x, label: t(`enums.bookType.${x}`) }))} /></Field>
        <Field label={t('books.category')}><input className="input" list="book-cats" value={v.category || ''} onChange={set('category')} /><datalist id="book-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist></Field>
        <Field label={t('books.subject')}><Select value={v.subject} onChange={set('subject')} placeholder="—" options={subjects.rows.map((s) => ({ value: s._id, label: loc(s.name, i18n.language) }))} /></Field>
        <Field label={t('books.batches')} hint={t('books.batchesHint')} span>
          <div className="flex flex-wrap gap-2">{batches.rows.map((b) => {
            const on = (v.batches || []).includes(b._id);
            return <button key={b._id} type="button" onClick={() => setV((s) => ({ ...s, batches: on ? s.batches.filter((x) => x !== b._id) : [...s.batches, b._id] }))} className={cx('rounded-full px-3 py-1 text-sm ring-1', on ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>{b.name}</button>;
          })}</div>
        </Field>
        <Field label={t('books.author')}><input className="input" value={v.author || ''} onChange={set('author')} /></Field>
        <Field label={t('books.publisher')}><input className="input" value={v.publisher || ''} onChange={set('publisher')} /></Field>
        <Field label={t('books.edition')}><input className="input" value={v.edition || ''} onChange={set('edition')} /></Field>
        <Field label={t('books.language')}><input className="input" value={v.language || ''} onChange={set('language')} /></Field>
        <Field label={t('books.price')}><input className="input" type="number" min="0" value={v.price} onChange={set('price')} /></Field>
        <Field label={t('books.perStudent')} hint={t('books.perStudentHint')}><input className="input" type="number" min="1" value={v.perStudent} onChange={set('perStudent')} /></Field>
        <Field label={t('books.lowStockAt')}><input className="input" type="number" min="0" value={v.lowStockAt} onChange={set('lowStockAt')} /></Field>
        {row ? <Field label={t('books.status')}><Select value={v.status} onChange={set('status')} placeholder={null} options={['active', 'inactive'].map((x) => ({ value: x, label: t(`enums.status.${x}`, x) }))} /></Field>
          : <Field label={t('books.openingStock')} hint={t('books.openingHint')}><input className="input" type="number" min="0" value={v.openingStock} onChange={set('openingStock')} /></Field>}
        <Field label={t('books.notes')} span><textarea className="input" rows={2} value={v.notes || ''} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}

function ItemDetail({ id, onClose }) {
  const { t } = useTranslation();
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!id) return;
    setD(null);
    api.get(`/books/items/${id}`).then((r) => setD(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, [id]);
  return (
    <Modal open={!!id} onClose={onClose} title={d ? `${d.item.code} · ${d.item.title}` : '…'} size="lg">
      {!d ? <Loading /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {[[t('books.stock'), d.item.stock], [t('enums.bookTxn.purchase'), d.item.totals.purchased], [t('enums.bookTxn.issue'), d.item.totals.issued], [t('enums.bookTxn.return'), d.item.totals.returned], [t('books.rep.damaged'), d.item.totals.damaged], [t('enums.bookTxn.adjust'), d.item.totals.adjusted], [t('books.holders'), d.holders], [t('books.costPrice'), fmtMoney(d.item.costPrice)]].map(([k, val]) => (
              <div key={k} className="rounded-lg bg-slate-50 px-3 py-2"><p className="text-xs text-slate-500">{k}</p><p className="font-bold text-slate-900">{val}</p></div>
            ))}
          </div>
          <LedgerTable rows={d.ledger} />
        </div>
      )}
    </Modal>
  );
}

function Items() {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const list = useList('/books/items', { limit: 20 });
  const [form, setForm] = useState(null);
  const [detail, setDetail] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const exportData = async () => {
    const rows = await fetchAll('/books/items', { ...list.filters, q: list.q });
    return { headers: [t('books.code'), t('books.title'), t('books.type'), t('books.category'), t('books.batches'), t('books.price'), t('books.stock'), t('enums.bookTxn.issue'), t('books.rep.damaged')], rows: rows.map((i) => [i.code, i.title, t(`enums.bookType.${i.type}`), i.category || '', (i.batches || []).map((b) => b.name).join(', '), i.price, i.stock, i.totals?.issued || 0, i.totals?.damaged || 0]) };
  };
  const damage = (i) => setPrompt({ title: `${t('books.damageTitle')}: ${i.title}`, fields: [{ name: 'qty', label: t('books.qty'), type: 'number', default: 1 }, { name: 'reason', label: t('books.reason'), type: 'textarea' }], onSubmit: async (v) => { await api.post(`/books/items/${i._id}/damage`, { qty: Number(v.qty), reason: v.reason }); toast.success(t('books.saved')); list.reload(); } });
  const adjust = (i) => setPrompt({ title: `${t('books.adjustTitle')}: ${i.title}`, hint: t('books.adjustHint'), fields: [{ name: 'delta', label: t('books.delta'), type: 'number' }, { name: 'reason', label: t('books.reason'), type: 'textarea' }], onSubmit: async (v) => { await api.post(`/books/items/${i._id}/adjust`, { delta: Number(v.delta), reason: v.reason }); toast.success(t('books.saved')); list.reload(); } });
  return (
    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={t('mod.search')} />
        <div className="w-full sm:w-44"><Select value={list.filters.type || ''} onChange={(x) => list.setFilter('type', x)} placeholder={`${t('books.type')}: ${t('mod.all')}`} options={TYPES.map((x) => ({ value: x, label: t(`enums.bookType.${x}`) }))} /></div>
        <div className="w-full sm:w-44"><BatchSelect includeAll value={list.filters.batch} onChange={(x) => list.setFilter('batch', x)} /></div>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={list.filters.lowStock === '1'} onChange={(e) => list.setFilter('lowStock', e.target.checked ? '1' : '')} />{t('books.lowOnly')}</label>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={list.filters.status === 'all'} onChange={(e) => list.setFilter('status', e.target.checked ? 'all' : '')} />{t('books.showInactive')}</label>
        <div className="ml-auto flex gap-2"><ExportMenu title={t('books.tabs.items')} filename="books-inventory" getData={exportData} /><button className="btn btn-primary" onClick={() => setForm({})}><Plus className="h-4 w-4" />{t('books.add')}</button></div>
      </div>
      {list.loading && !list.rows.length ? <Loading /> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <Th cols={[t('books.code'), t('books.title'), t('books.type'), t('books.batches'), t('books.price'), t('books.perStudent'), t('books.stock'), '']} />
            <tbody className="divide-y divide-slate-100">
              {list.rows.map((i) => (
                <tr key={i._id} className={cx('hover:bg-orange-50/40', i.status !== 'active' && 'opacity-60')}>
                  <td className="px-3 py-2 font-mono text-xs">{i.code}</td>
                  <td className="px-3 py-2"><button className="text-left font-medium text-slate-900 hover:text-brand-700" onClick={() => setDetail(i._id)}>{i.title}</button><span className="block text-xs text-slate-500">{[i.category, i.author].filter(Boolean).join(' · ')}{i.status !== 'active' ? ` · ${t('books.inactive')}` : ''}</span></td>
                  <td className="px-3 py-2"><Badge tone="slate">{t(`enums.bookType.${i.type}`)}</Badge></td>
                  <td className="px-3 py-2 text-xs text-slate-600">{(i.batches || []).map((b) => b.name).join(', ') || '—'}</td>
                  <td className="px-3 py-2">{fmtMoney(i.price)}</td>
                  <td className="px-3 py-2">{i.perStudent}</td>
                  <td className={cx('px-3 py-2 text-base font-bold', i.stock <= i.lowStockAt ? 'text-red-600' : 'text-slate-900')}>{i.stock}</td>
                  <td className="px-3 py-2"><div className="flex justify-end gap-1">
                    <button className="icon-btn hover:text-brand-700" title={t('books.history')} onClick={() => setDetail(i._id)}><History className="h-4 w-4" /></button>
                    <button className="icon-btn hover:text-brand-700" title={t('mod.edit')} onClick={() => setForm({ row: i })}><Pencil className="h-4 w-4" /></button>
                    <button className="icon-btn hover:text-red-600" title={t('books.damage')} onClick={() => damage(i)}><Trash2 className="h-4 w-4" /></button>
                    {isAdmin && <button className="btn btn-outline btn-sm" onClick={() => adjust(i)}>±</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      <ItemForm open={!!form} row={form?.row} onClose={() => setForm(null)} onSaved={list.reload} />
      <ItemDetail id={detail} onClose={() => setDetail(null)} />
      <PromptModal open={!!prompt} onClose={() => setPrompt(null)} {...(prompt || { fields: [] })} />
    </Card>
  );
}

/* ======================================================================
 * PURCHASES / STOCK IN
 * ==================================================================== */
const useItemOptions = (batch) => {
  const [items, setItems] = useState([]);
  useEffect(() => {
    api.get('/books/items/options', { params: batch ? { batch } : {} }).then((r) => setItems(r.data.data)).catch(() => setItems([]));
  }, [batch]);
  return items;
};

function PurchaseForm({ open, onClose, row, onSaved }) {
  const { t } = useTranslation();
  const items = useItemOptions();
  const [v, setV] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setV({ date: toDateInput(row?.date || new Date()), supplier: row?.supplier || '', invoiceNo: row?.invoiceNo || '', note: row?.note || '', lines: row ? row.lines : [{ item: '', qty: 1, unitCost: 0 }], requestId: newId() });
  }, [open, row]);
  const setLine = (i, k, val) => setV((s) => ({ ...s, lines: s.lines.map((l, j) => (j === i ? { ...l, [k]: val } : l)) }));
  const total = (v.lines || []).reduce((a, l) => a + Number(l.qty || 0) * Number(l.unitCost || 0), 0);
  const save = async () => {
    setBusy(true);
    try {
      if (row) await api.put(`/books/purchases/${row._id}`, { date: v.date, supplier: v.supplier, invoiceNo: v.invoiceNo, note: v.note });
      else await api.post('/books/purchases', { ...v, lines: v.lines.map((l) => ({ item: l.item, qty: Number(l.qty), unitCost: Number(l.unitCost || 0) })) });
      toast.success(t('books.saved'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={row ? `${row.purchaseNo}` : t('books.purchase.add')} size="lg" footer={<><button className="btn btn-outline" onClick={onClose}>{t('mod.cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy && <Spinner className="h-4 w-4" />}{t('mod.save')}</button></>}>
      {row && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t('books.purchase.editHint')}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('books.purchase.date')}><input type="date" className="input" value={v.date || ''} onChange={(e) => setV((s) => ({ ...s, date: e.target.value }))} /></Field>
        <Field label={t('books.purchase.supplier')}><input className="input" value={v.supplier || ''} onChange={(e) => setV((s) => ({ ...s, supplier: e.target.value }))} /></Field>
        <Field label={t('books.purchase.invoice')}><input className="input" value={v.invoiceNo || ''} onChange={(e) => setV((s) => ({ ...s, invoiceNo: e.target.value }))} /></Field>
      </div>
      <div className="mt-4 space-y-2">
        <span className="label">{t('books.purchase.lines')}</span>
        {(v.lines || []).map((l, i) => (
          <div key={i} className="grid grid-cols-12 items-end gap-2">
            <div className="col-span-12 sm:col-span-6">{row ? <p className="py-2 text-sm font-medium">{l.code} · {l.title}</p> : <Select value={l.item} onChange={(x) => setLine(i, 'item', x)} placeholder={t('books.item')} options={items.map((it) => ({ value: it._id, label: `${it.code} · ${it.title} (${it.stock})` }))} />}</div>
            <div className="col-span-4 sm:col-span-2"><input className="input" type="number" min="1" disabled={!!row} value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value)} aria-label={t('books.qty')} /></div>
            <div className="col-span-6 sm:col-span-3"><input className="input" type="number" min="0" disabled={!!row} value={l.unitCost} onChange={(e) => setLine(i, 'unitCost', e.target.value)} aria-label={t('books.purchase.unitCost')} placeholder={t('books.purchase.unitCost')} /></div>
            <div className="col-span-2 sm:col-span-1">{!row && v.lines.length > 1 && <button className="icon-btn hover:text-red-600" onClick={() => setV((s) => ({ ...s, lines: s.lines.filter((_, j) => j !== i) }))}><XCircle className="h-4 w-4" /></button>}</div>
          </div>
        ))}
        {!row && <button className="btn btn-outline btn-sm" onClick={() => setV((s) => ({ ...s, lines: [...s.lines, { item: '', qty: 1, unitCost: 0 }] }))}><Plus className="h-4 w-4" />{t('books.purchase.addLine')}</button>}
        <p className="text-right text-sm font-semibold">{t('books.purchase.total')}: {fmtMoney(row ? row.total : total)}</p>
      </div>
      <Field label={t('books.purchase.note')}><textarea className="input" rows={2} value={v.note || ''} onChange={(e) => setV((s) => ({ ...s, note: e.target.value }))} /></Field>
    </Modal>
  );
}

function Purchases() {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const list = useList('/books/purchases', { limit: 20 });
  const [form, setForm] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const cancel = (p) => setPrompt({ title: `${t('books.purchase.cancel')}: ${p.purchaseNo}`, danger: true, fields: [{ name: 'reason', label: t('books.reason'), type: 'textarea' }], onSubmit: async (v) => { await api.post(`/books/purchases/${p._id}/cancel`, v); toast.success(t('books.saved')); list.reload(); } });
  const exportData = async () => {
    const rows = await fetchAll('/books/purchases', { ...list.filters, q: list.q });
    return { headers: [t('books.purchase.no'), t('books.purchase.date'), t('books.purchase.supplier'), t('books.purchase.invoice'), t('books.purchase.lines'), t('books.purchase.total'), t('books.status')], rows: rows.map((p) => [p.purchaseNo, fmtDate(p.date), p.supplier || '', p.invoiceNo || '', p.lines.map((l) => `${l.title} x${l.qty}`).join('; '), p.total, p.status]) };
  };
  return (
    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={t('mod.search')} />
        <input type="date" className="input w-auto" value={list.filters.from || ''} onChange={(e) => list.setFilter('from', e.target.value)} aria-label={t('mod.from')} />
        <input type="date" className="input w-auto" value={list.filters.to || ''} onChange={(e) => list.setFilter('to', e.target.value)} aria-label={t('mod.to')} />
        <span className="text-sm text-slate-500">{t('books.purchase.sum')}: <b className="text-slate-900">{fmtMoney(list.extra.summary?.amount || 0)}</b></span>
        <div className="ml-auto flex gap-2"><ExportMenu title={t('books.tabs.purchases')} filename="books-purchases" getData={exportData} /><button className="btn btn-primary" onClick={() => setForm({})}><PackagePlus className="h-4 w-4" />{t('books.purchase.add')}</button></div>
      </div>
      {list.loading && !list.rows.length ? <Loading /> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-sm">
          <Th cols={[t('books.purchase.no'), t('books.purchase.date'), t('books.purchase.supplier'), t('books.purchase.lines'), t('books.purchase.total'), t('books.status'), '']} />
          <tbody className="divide-y divide-slate-100">{list.rows.map((p) => (
            <tr key={p._id} className={cx('hover:bg-orange-50/40', p.status === 'cancelled' && 'opacity-60')}>
              <td className="px-3 py-2 font-mono text-xs">{p.purchaseNo}<span className="block text-slate-400">{p.createdByName}</span></td>
              <td className="px-3 py-2">{fmtDate(p.date)}</td>
              <td className="px-3 py-2">{p.supplier || '—'}<span className="block text-xs text-slate-500">{p.invoiceNo}</span></td>
              <td className="px-3 py-2 text-xs">{p.lines.map((l) => <span key={l._id} className="block">{l.title} × {l.qty}</span>)}</td>
              <td className="px-3 py-2 font-semibold">{fmtMoney(p.total)}</td>
              <td className="px-3 py-2">{p.status === 'cancelled' ? <Badge tone="red" title={p.cancelled?.reason}>{t('books.purchase.cancelled')}</Badge> : <Badge tone="green">{t('enums.status.active', 'Active')}</Badge>}{p.edits?.length > 0 && <span className="ml-1 text-xs text-slate-400">{t('books.purchase.edited')}</span>}{p.cancelled?.reason && <span className="block text-xs text-slate-500">{p.cancelled.reason}</span>}</td>
              <td className="px-3 py-2"><div className="flex justify-end gap-1">
                <button className="icon-btn hover:text-brand-700" title={t('mod.edit')} onClick={() => setForm({ row: p })}><Pencil className="h-4 w-4" /></button>
                {isAdmin && p.status === 'active' && <button className="icon-btn hover:text-red-600" title={t('books.purchase.cancel')} onClick={() => cancel(p)}><XCircle className="h-4 w-4" /></button>}
              </div></td>
            </tr>
          ))}</tbody></table></div>
      )}
      <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      <PurchaseForm open={!!form} row={form?.row} onClose={() => setForm(null)} onSaved={list.reload} />
      <PromptModal open={!!prompt} onClose={() => setPrompt(null)} {...(prompt || { fields: [] })} />
    </Card>
  );
}

/* ======================================================================
 * ISSUE (single or bulk)
 * ==================================================================== */
function StudentFinder({ onPick, exclude = [] }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) return setRows([]);
    const id = setTimeout(() => api.get('/students', { params: { q, status: 'active', limit: 10 } }).then((r) => setRows(r.data.data)).catch(() => setRows([])), 300);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <div className="relative">
      <SearchBox value={q} onChange={setQ} placeholder={t('books.issue.findStudent')} />
      {rows.length > 0 && (
        <div className="absolute z-20 mt-1 w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-lg">
          {rows.filter((s) => !exclude.includes(s._id)).map((s) => (
            <button key={s._id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-orange-50" onClick={() => { onPick(s); setQ(''); setRows([]); }}>
              <b>{s.name}</b> <span className="text-xs text-slate-500">{s.rollNo} · {s.batch?.name || ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function IssuePanel() {
  const { t } = useTranslation();
  const [mode, setMode] = useState('batch');
  const [batch, setBatch] = useState('');
  const [picked, setPicked] = useState([]);
  const [lines, setLines] = useState([{ item: '', qty: 1 }]);
  const [kind, setKind] = useState('regular');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(toDateInput(new Date()));
  const [preview, setPreview] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [requestId, setRequestId] = useState(newId());
  const items = useItemOptions(mode === 'batch' ? batch : '');
  const itemIds = lines.map((l) => l.item).filter(Boolean);
  const studentKey = mode === 'batch' ? batch : picked.map((s) => s._id).join(',');

  const loadPreview = useCallback(() => {
    if (!itemIds.length || !studentKey) return setPreview(null);
    const params = { items: itemIds.join(','), ...(mode === 'batch' ? { batch } : { students: studentKey }) };
    api.get('/books/issue/preview', { params }).then((r) => {
      setPreview(r.data.data);
      // pre-select everyone who does not already have every chosen item
      setChosen(r.data.data.students.filter((row) => kind !== 'regular' || Object.values(row.items).some((c) => c.held < c.limit)).map((row) => row.student._id));
    }).catch((e) => toast.error(errMsg(e)));
  }, [itemIds.join(','), studentKey, mode, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadPreview(); }, [loadPreview]);

  const needed = (id) => chosen.length * Number(lines.find((l) => l.item === id)?.qty || 1);
  const submit = async () => {
    if (!chosen.length || !itemIds.length) return;
    if (!window.confirm(t('books.issue.confirm', { n: chosen.length, lines: itemIds.length }))) return;
    setBusy(true);
    try {
      const r = await api.post('/books/issue', { students: chosen, lines: lines.filter((l) => l.item).map((l) => ({ item: l.item, qty: Number(l.qty || 1) })), kind, note, issuedAt: date, requestId });
      setResult(r.data.data);
      setRequestId(newId());
      const s = r.data.data.summary;
      if (s.issued) toast.success(t('books.issue.summary', { issued: s.issued, dup: s.duplicate, oos: s.outOfStock }));
      else toast.error(t('books.issue.none'));
      loadPreview();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card title={t('books.issue.who')}>
        <div className="mb-3 flex gap-2">{['batch', 'students'].map((m) => <button key={m} type="button" onClick={() => { setMode(m); setResult(null); }} className={cx('rounded-full px-4 py-1.5 text-sm', mode === m ? 'bg-brand-700 text-white' : 'bg-white ring-1 ring-slate-200')}>{t(m === 'batch' ? 'books.issue.byBatch' : 'books.issue.byStudents')}</button>)}</div>
        {mode === 'batch' ? <div className="sm:w-72"><BatchSelect value={batch} onChange={setBatch} /></div> : (
          <div className="space-y-2">
            <StudentFinder onPick={(s) => setPicked((p) => [...p, s])} exclude={picked.map((s) => s._id)} />
            <div className="flex flex-wrap gap-2">{picked.map((s) => <span key={s._id} className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-3 py-1 text-sm">{s.name}<button onClick={() => setPicked((p) => p.filter((x) => x._id !== s._id))}><XCircle className="h-3.5 w-3.5 text-slate-400" /></button></span>)}</div>
          </div>
        )}
      </Card>
      <Card title={t('books.issue.what')}>
        <div className="space-y-2">
          {lines.map((l, i) => {
            const it = items.find((x) => x._id === l.item);
            return (
              <div key={i} className="grid grid-cols-12 items-center gap-2">
                <div className="col-span-12 sm:col-span-7"><Select value={l.item} onChange={(x) => setLines((s) => s.map((y, j) => (j === i ? { ...y, item: x } : y)))} placeholder={t('books.item')} options={items.filter((x) => x._id === l.item || !itemIds.includes(x._id)).map((x) => ({ value: x._id, label: `${x.code} · ${x.title}  [${t('books.stock')}: ${x.stock}]` }))} /></div>
                <div className="col-span-4 sm:col-span-2"><input className="input" type="number" min="1" value={l.qty} onChange={(e) => setLines((s) => s.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)))} aria-label={t('books.qty')} /></div>
                <div className="col-span-6 sm:col-span-2 text-xs">{it && needed(it._id) > it.stock && <span className="font-semibold text-red-600">{t('books.issue.stockShort', { n: it.stock })}</span>}</div>
                <div className="col-span-2 sm:col-span-1">{lines.length > 1 && <button className="icon-btn hover:text-red-600" onClick={() => setLines((s) => s.filter((_, j) => j !== i))}><XCircle className="h-4 w-4" /></button>}</div>
              </div>
            );
          })}
          <button className="btn btn-outline btn-sm" onClick={() => setLines((s) => [...s, { item: '', qty: 1 }])}><Plus className="h-4 w-4" />{t('books.purchase.addLine')}</button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Field label={t('books.issue.kind')}><Select value={kind} onChange={setKind} placeholder={null} options={['regular', 'replacement', 'extra'].map((k) => ({ value: k, label: t(`enums.issueKind.${k}`) }))} /></Field>
          <Field label={t('books.issue.date')}><input type="date" className="input" max={toDateInput(new Date())} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label={`${t('books.issue.note')}${kind !== 'regular' ? ' *' : ''}`}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind !== 'regular' ? t('books.issue.noteReq') : ''} /></Field>
        </div>
      </Card>

      {preview && (
        <Card title={`${t('books.issue.preview')} (${chosen.length}/${preview.students.length})`} bodyClass="p-0" action={<button className="btn btn-primary" disabled={busy || !chosen.length} onClick={submit}>{busy ? <Spinner className="h-4 w-4" /> : <BookCopy className="h-4 w-4" />}{busy ? t('books.issue.submitting') : t('books.issue.submit')}</button>}>
          <div className="max-h-[420px] overflow-auto"><table className="w-full text-sm">
            <Th cols={[<input key="all" type="checkbox" checked={chosen.length === preview.students.length && chosen.length > 0} onChange={(e) => setChosen(e.target.checked ? preview.students.map((r) => r.student._id) : [])} />, t('mod.student'), ...preview.items.map((i) => i.title)]} />
            <tbody className="divide-y divide-slate-100">{preview.students.map((r) => (
              <tr key={r.student._id} className="hover:bg-orange-50/40">
                <td className="px-3 py-2"><input type="checkbox" checked={chosen.includes(r.student._id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, r.student._id] : c.filter((x) => x !== r.student._id)))} /></td>
                <td className="px-3 py-2">{r.student.name}<span className="block text-xs text-slate-500">{r.student.rollNo}</span></td>
                {preview.items.map((i) => { const c = r.items[i._id]; return <td key={i._id} className="px-3 py-2"><StateBadge s={c.status} /> <span className="text-xs text-slate-500">{c.held}/{c.limit}</span></td>; })}
              </tr>
            ))}</tbody></table></div>
        </Card>
      )}

      {result && (
        <Card title={t('books.issue.results')} bodyClass="p-0">
          {result.slips.length > 0 && <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3"><span className="text-sm text-slate-500">{t('books.issue.slips')}:</span>{result.slips.map((s) => <a key={s.slipNo} href={fileUrl(s.pdf)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-3 py-1 font-mono text-xs text-brand-700 hover:bg-orange-100"><FileText className="h-3.5 w-3.5" />{s.slipNo}</a>)}</div>}
          <div className="max-h-[360px] overflow-auto"><table className="w-full text-sm"><Th cols={[t('mod.student'), t('books.item'), t('books.qty'), t('books.issue.results'), '']} />
            <tbody className="divide-y divide-slate-100">{result.results.map((r, i) => (
              <tr key={i}><td className="px-3 py-2">{r.studentName} <span className="text-xs text-slate-500">{r.rollNo}</span></td><td className="px-3 py-2">{r.itemTitle}</td><td className="px-3 py-2">{r.qty}</td>
                <td className="px-3 py-2"><Badge tone={r.result === 'issued' ? 'green' : r.result === 'duplicate' || r.result === 'already_done' ? 'amber' : 'red'}>{t(`enums.issueResult.${r.result}`)}</Badge></td>
                <td className="px-3 py-2 text-xs text-slate-500">{r.result !== 'issued' ? r.message : r.slipNo}</td></tr>
            ))}</tbody></table></div>
        </Card>
      )}
    </div>
  );
}

/* ======================================================================
 * DISTRIBUTION HISTORY (returns, cancel, acknowledgement)
 * ==================================================================== */
function useIssueActions(reload) {
  const { t } = useTranslation();
  const [prompt, setPrompt] = useState(null);
  const ret = (r) => setPrompt({
    title: `${t('books.hist.return')}: ${r.itemTitle} · ${r.studentName}`,
    fields: [{ name: 'qty', label: t('books.qty'), type: 'number', default: r.qty - r.returnedQty }, { name: 'condition', label: t('books.hist.condition'), default: 'good', options: [{ value: 'good', label: t('books.hist.good') }, { value: 'damaged', label: t('books.hist.damaged') }] }, { name: 'note', label: t('books.notes') }],
    onSubmit: async (v) => { await api.post(`/books/issues/${r._id}/return`, { ...v, qty: Number(v.qty) }); toast.success(t('books.saved')); reload(); },
  });
  const cancel = (r) => setPrompt({ title: `${t('books.hist.cancel')}: ${r.itemTitle} · ${r.studentName}`, hint: t('books.hist.cancelHint'), danger: true, fields: [{ name: 'reason', label: t('books.reason'), type: 'textarea' }], onSubmit: async (v) => { await api.post(`/books/issues/${r._id}/cancel`, v); toast.success(t('books.saved')); reload(); } });
  const ack = async (slipNo) => {
    try {
      await api.post(`/books/slips/${encodeURIComponent(slipNo)}/ack`);
      toast.success(t('books.saved'));
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return { ret, cancel, ack, modal: <PromptModal open={!!prompt} onClose={() => setPrompt(null)} {...(prompt || { fields: [] })} /> };
}

function IssueRows({ rows, actions, showStudent = true }) {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const ackLabel = (r) => (r.acknowledged?.at ? `${t(r.acknowledged.via === 'app' ? 'books.hist.ackApp' : 'books.hist.ackOffice')} · ${fmtDate(r.acknowledged.at)}` : null);
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-sm">
      <Th cols={[t('books.hist.slip'), t('books.hist.issuedAt'), ...(showStudent ? [t('mod.student')] : []), t('books.item'), t('books.qty'), t('books.status'), t('books.hist.ack'), '']} />
      <tbody className="divide-y divide-slate-100">{rows.map((r) => (
        <tr key={r._id} className={cx('hover:bg-orange-50/40', r.status === 'cancelled' && 'opacity-60')}>
          <td className="px-3 py-2 font-mono text-xs"><a className="text-brand-700 hover:underline" href={fileUrl(r.slipPdf)} target="_blank" rel="noreferrer">{r.slipNo}</a></td>
          <td className="px-3 py-2">{fmtDateTime(r.issuedAt)}<span className="block text-xs text-slate-500">{r.issuedByName}</span></td>
          {showStudent && <td className="px-3 py-2"><Link className="font-medium text-slate-900 hover:text-brand-700" to={`/books?tab=student&student=${r.student}`}>{r.studentName}</Link><span className="block text-xs text-slate-500">{r.rollNo} · {r.batchName}</span></td>}
          <td className="px-3 py-2">{r.itemTitle}<span className="block text-xs text-slate-500">{r.itemCode}{r.kind !== 'regular' ? ` · ${t(`enums.issueKind.${r.kind}`)}` : ''}{r.note ? ` · ${r.note}` : ''}</span></td>
          <td className="px-3 py-2">{r.qty}{r.returnedQty > 0 && <span className="block text-xs text-slate-500">↩ {r.returnedQty}{r.damagedQty ? ` (${r.damagedQty} ${t('books.rep.damaged').toLowerCase()})` : ''}</span>}</td>
          <td className="px-3 py-2"><Badge tone={ISSUE_TONE[r.status]}>{t(`enums.issueStatus.${r.status}`)}</Badge>{r.cancelled?.reason && <span className="block text-xs text-slate-500">{r.cancelled.reason}</span>}</td>
          <td className="px-3 py-2 text-xs">{ackLabel(r) || (r.status !== 'cancelled' && <button className="text-brand-700 hover:underline" onClick={() => actions.ack(r.slipNo)}>{t('books.hist.markAck')}</button>)}</td>
          <td className="px-3 py-2"><div className="flex justify-end gap-1">
            {r.status !== 'cancelled' && r.returnedQty < r.qty && <button className="icon-btn hover:text-brand-700" title={t('books.hist.return')} onClick={() => actions.ret(r)}><Undo2 className="h-4 w-4" /></button>}
            {isAdmin && r.status === 'issued' && <button className="icon-btn hover:text-red-600" title={t('books.hist.cancel')} onClick={() => actions.cancel(r)}><XCircle className="h-4 w-4" /></button>}
          </div></td>
        </tr>
      ))}</tbody></table></div>
  );
}

function HistoryTab() {
  const { t } = useTranslation();
  const list = useList('/books/issues', { limit: 25 });
  const actions = useIssueActions(list.reload);
  const items = useItemOptions();
  const exportData = async () => {
    const rows = await fetchAll('/books/issues', { ...list.filters, q: list.q });
    return { headers: [t('books.hist.slip'), t('books.hist.issuedAt'), t('mod.student'), t('mod.rollNo'), t('mod.batch'), t('books.code'), t('books.item'), t('books.qty'), t('books.hist.returned'), t('books.status'), t('books.issue.kind'), t('books.hist.issuedBy'), t('books.hist.ack')], rows: rows.map((r) => [r.slipNo, fmtDateTime(r.issuedAt), r.studentName, r.rollNo || '', r.batchName || '', r.itemCode || '', r.itemTitle, r.qty, r.returnedQty, t(`enums.issueStatus.${r.status}`), t(`enums.issueKind.${r.kind}`), r.issuedByName || '', r.acknowledged?.at ? fmtDateTime(r.acknowledged.at) : '']) };
  };
  return (
    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={t('mod.search')} />
        <div className="w-full sm:w-44"><BatchSelect includeAll value={list.filters.batch} onChange={(x) => list.setFilter('batch', x)} /></div>
        <div className="w-full sm:w-52"><Select value={list.filters.item || ''} onChange={(x) => list.setFilter('item', x)} placeholder={`${t('books.item')}: ${t('mod.all')}`} options={items.map((i) => ({ value: i._id, label: i.title }))} /></div>
        <div className="w-full sm:w-40"><Select value={list.filters.status || ''} onChange={(x) => list.setFilter('status', x)} placeholder={`${t('books.status')}: ${t('mod.all')}`} options={['issued', 'partially_returned', 'returned', 'cancelled'].map((s) => ({ value: s, label: t(`enums.issueStatus.${s}`) }))} /></div>
        <div className="w-full sm:w-40"><Select value={list.filters.ack || ''} onChange={(x) => list.setFilter('ack', x)} placeholder={`${t('books.hist.ack')}: ${t('mod.all')}`} options={[{ value: 'yes', label: t('mod.yes') }, { value: 'no', label: t('books.hist.ackNo') }]} /></div>
        <input type="date" className="input w-auto" value={list.filters.from || ''} onChange={(e) => list.setFilter('from', e.target.value)} aria-label={t('mod.from')} />
        <input type="date" className="input w-auto" value={list.filters.to || ''} onChange={(e) => list.setFilter('to', e.target.value)} aria-label={t('mod.to')} />
        <span className="text-sm text-slate-500">{t('books.hist.copiesOut')}: <b>{list.extra.summary?.copies ?? 0}</b> · {t('books.hist.copiesBack')}: <b>{list.extra.summary?.returned ?? 0}</b></span>
        <div className="ml-auto"><ExportMenu title={t('books.tabs.history')} filename="books-distribution" getData={exportData} /></div>
      </div>
      {list.loading && !list.rows.length ? <Loading /> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : <IssueRows rows={list.rows} actions={actions} />}
      <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
      {actions.modal}
    </Card>
  );
}

/* ======================================================================
 * STUDENT-WISE
 * ==================================================================== */
function StudentTab() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const id = params.get('student') || '';
  const [d, setD] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!id) return setD(null);
    api.get(`/books/students/${id}`).then((r) => setD(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, [id, tick]);
  const actions = useIssueActions(() => setTick((x) => x + 1));
  const pick = (s) => setParams((p) => { p.set('student', s._id); return p; }, { replace: true });
  return (
    <div className="space-y-4">
      <Card title={t('books.stu.pick')}><StudentFinder onPick={pick} /></Card>
      {id && !d && <Loading />}
      {d && (
        <>
          <Card title={`${d.student.name} · ${d.student.rollNo || ''} · ${d.student.batch?.name || ''}`} action={<div className="flex gap-2 text-xs">{['pending', 'partial', 'issued', 'returned'].map((s) => <span key={s}><StateBadge s={s} /> {d.summary[s]}</span>)}</div>} bodyClass="p-0">
            {!d.items.length ? <EmptyState title={t('books.stu.noItems')} /> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><Th cols={[t('books.code'), t('books.item'), t('books.type'), t('books.stu.entitled'), t('books.stu.held'), t('books.status'), t('books.stu.lastIssued')]} />
                <tbody className="divide-y divide-slate-100">{d.items.map((r) => (
                  <tr key={r.item._id}><td className="px-3 py-2 font-mono text-xs">{r.item.code}</td><td className="px-3 py-2 font-medium">{r.item.title}</td><td className="px-3 py-2 text-xs">{t(`enums.bookType.${r.item.type}`)}</td>
                    <td className="px-3 py-2">{r.entitled || '—'}</td><td className="px-3 py-2 font-semibold">{r.held}</td><td className="px-3 py-2"><StateBadge s={r.status} /></td><td className="px-3 py-2 text-xs">{r.lastIssuedAt ? fmtDate(r.lastIssuedAt) : '—'}</td></tr>
                ))}</tbody></table></div>
            )}
          </Card>
          <Card title={t('books.history')} bodyClass="p-0">{!d.issues.length ? <EmptyState title={t('mod.noData')} /> : <IssueRows rows={d.issues} actions={actions} showStudent={false} />}</Card>
          {actions.modal}
        </>
      )}
    </div>
  );
}

/* ======================================================================
 * REPORTS
 * ==================================================================== */
function Reports() {
  const { t } = useTranslation();
  const [view, setView] = useState('batch');
  const [batch, setBatch] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (view === 'batch' && !batch) return setD(null);
    setLoading(true);
    const req = view === 'batch' ? api.get('/books/reports/batch', { params: { batch, status: status || undefined } }) : api.get('/books/reports/items', { params: { batch: batch || undefined, from: from || undefined, to: to || undefined } });
    req.then((r) => setD(r.data.data)).catch((e) => toast.error(errMsg(e))).finally(() => setLoading(false));
  }, [view, batch, status, from, to]);
  const batchExport = async () => ({
    headers: [t('mod.student'), t('mod.rollNo'), ...d.items.map((i) => i.title)],
    rows: d.students.map((r) => [r.student.name, r.student.rollNo || '', ...d.items.map((i) => `${t(`enums.bookState.${r.cells[i._id].status}`)} (${r.cells[i._id].held}/${i.perStudent})`)]),
  });
  const itemExport = async () => ({ headers: [t('books.code'), t('books.item'), t('books.hist.copiesOut'), t('books.hist.copiesBack'), t('books.rep.damaged'), t('books.rep.students'), t('books.stock')], rows: d.map((r) => [r.code || '', r.title, r.copies, r.returned, r.damaged, r.students, r.stock ?? '']) });
  return (
    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
        {['batch', 'items'].map((v) => <button key={v} onClick={() => { setView(v); setD(null); }} className={cx('rounded-full px-4 py-1.5 text-sm', view === v ? 'bg-brand-700 text-white' : 'bg-white ring-1 ring-slate-200')}>{t(`books.rep.${v}`)}</button>)}
        <div className="w-full sm:w-48"><BatchSelect includeAll={view === 'items'} value={batch} onChange={setBatch} /></div>
        {view === 'batch' ? <div className="w-full sm:w-44"><Select value={status} onChange={setStatus} placeholder={`${t('books.status')}: ${t('mod.all')}`} options={['pending', 'partial', 'issued', 'returned'].map((s) => ({ value: s, label: t(`enums.bookState.${s}`) }))} /></div> : (
          <><input type="date" className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t('mod.from')} /><input type="date" className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('mod.to')} /></>
        )}
        {d && <div className="ml-auto"><ExportMenu title={`${t('books.tabs.reports')} · ${view === 'batch' ? d.batch?.name : t('books.rep.items')}`} filename={`books-${view}`} getData={view === 'batch' ? batchExport : itemExport} /></div>}
      </div>
      {loading ? <Loading /> : !d ? <EmptyState title={t('mod.selectBatch')} /> : view === 'batch' ? (
        <>
          <div className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">{d.items.map((i) => (
            <div key={i._id} className="rounded-xl border border-slate-200 p-3 text-sm"><p className="font-semibold">{i.title}</p><p className="mt-1 flex flex-wrap gap-2 text-xs">{['issued', 'partial', 'pending', 'returned'].map((s) => <span key={s}><StateBadge s={s} /> {i[s]}</span>)}</p><p className="mt-1 text-xs text-slate-500">{t('books.stock')}: {i.stock} · {t('books.rep.copiesOut')}: {i.copiesOut}</p></div>
          ))}</div>
          {!d.items.length ? <EmptyState title={t('books.stu.noItems')} /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm"><Th cols={[t('mod.student'), ...d.items.map((i) => i.title)]} />
              <tbody className="divide-y divide-slate-100">{d.students.map((r) => (
                <tr key={r.student._id} className="hover:bg-orange-50/40"><td className="px-3 py-2"><Link className="font-medium hover:text-brand-700" to={`/books?tab=student&student=${r.student._id}`}>{r.student.name}</Link><span className="block text-xs text-slate-500">{r.student.rollNo}</span></td>
                  {d.items.map((i) => <td key={i._id} className="px-3 py-2"><StateBadge s={r.cells[i._id].status} /></td>)}</tr>
              ))}</tbody></table></div>
          )}
        </>
      ) : !d.length ? <EmptyState title={t('mod.noData')} /> : (
        <div className="overflow-x-auto"><table className="w-full text-sm"><Th cols={[t('books.code'), t('books.item'), t('books.hist.copiesOut'), t('books.hist.copiesBack'), t('books.rep.damaged'), t('books.rep.students'), t('books.stock')]} />
          <tbody className="divide-y divide-slate-100">{d.map((r) => <tr key={r._id}><td className="px-3 py-2 font-mono text-xs">{r.code}</td><td className="px-3 py-2 font-medium">{r.title}</td><td className="px-3 py-2">{r.copies}</td><td className="px-3 py-2">{r.returned}</td><td className="px-3 py-2">{r.damaged}</td><td className="px-3 py-2">{r.students}</td><td className="px-3 py-2 font-semibold">{r.stock ?? '—'}</td></tr>)}</tbody></table></div>
      )}
    </Card>
  );
}

/* ======================================================================
 * STOCK LEDGER
 * ==================================================================== */
function LedgerTable({ rows }) {
  const { t } = useTranslation();
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><Th cols={[t('mod.date'), t('books.item'), t('books.type'), t('books.qty'), t('books.stockAfter'), t('mod.student'), t('books.reason'), t('books.hist.issuedBy')]} />
      <tbody className="divide-y divide-slate-100">{rows.map((r) => (
        <tr key={r._id}>
          <td className="whitespace-nowrap px-3 py-2 text-xs">{fmtDateTime(r.at)}</td>
          <td className="px-3 py-2 text-xs">{r.item?.code ? `${r.item.code} · ${r.item.title}` : ''}</td>
          <td className="px-3 py-2"><Badge tone={r.qty > 0 ? 'green' : r.qty < 0 ? 'red' : 'slate'}>{t(`enums.bookTxn.${r.kind}`)}</Badge></td>
          <td className={cx('px-3 py-2 font-bold', r.qty > 0 ? 'text-emerald-700' : r.qty < 0 ? 'text-red-600' : 'text-slate-500')}>{r.qty > 0 ? `+${r.qty}` : r.qty || `(${r.copies})`}</td>
          <td className="px-3 py-2">{r.stockAfter}</td>
          <td className="px-3 py-2 text-xs">{r.student?.name || ''}{r.slipNo ? <span className="block font-mono text-slate-400">{r.slipNo}</span> : ''}{r.purchase?.purchaseNo ? <span className="block font-mono text-slate-400">{r.purchase.purchaseNo}</span> : ''}</td>
          <td className="px-3 py-2 text-xs text-slate-600">{r.reason || ''}</td>
          <td className="px-3 py-2 text-xs">{r.byName}</td>
        </tr>
      ))}</tbody></table></div>
  );
}

function Ledger() {
  const { t } = useTranslation();
  const list = useList('/books/ledger', { limit: 25 });
  const items = useItemOptions();
  const exportData = async () => {
    const rows = await fetchAll('/books/ledger', list.filters);
    return { headers: [t('mod.date'), t('books.code'), t('books.item'), t('books.type'), t('books.qty'), t('books.stockAfter'), t('mod.student'), t('books.hist.slip'), t('books.reason'), t('books.hist.issuedBy')], rows: rows.map((r) => [fmtDateTime(r.at), r.item?.code || '', r.item?.title || '', t(`enums.bookTxn.${r.kind}`), r.qty, r.stockAfter, r.student?.name || '', r.slipNo || r.purchase?.purchaseNo || '', r.reason || '', r.byName || '']) };
  };
  return (
    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
        <div className="w-full sm:w-60"><Select value={list.filters.item || ''} onChange={(x) => list.setFilter('item', x)} placeholder={`${t('books.item')}: ${t('mod.all')}`} options={items.map((i) => ({ value: i._id, label: `${i.code} · ${i.title}` }))} /></div>
        <div className="w-full sm:w-48"><Select value={list.filters.kind || ''} onChange={(x) => list.setFilter('kind', x)} placeholder={`${t('books.type')}: ${t('mod.all')}`} options={['opening', 'purchase', 'purchase_cancel', 'issue', 'issue_cancel', 'return', 'return_damaged', 'damage', 'adjust'].map((k) => ({ value: k, label: t(`enums.bookTxn.${k}`) }))} /></div>
        <input type="date" className="input w-auto" value={list.filters.from || ''} onChange={(e) => list.setFilter('from', e.target.value)} aria-label={t('mod.from')} />
        <input type="date" className="input w-auto" value={list.filters.to || ''} onChange={(e) => list.setFilter('to', e.target.value)} aria-label={t('mod.to')} />
        <div className="ml-auto"><ExportMenu title={t('books.tabs.ledger')} filename="books-ledger" getData={exportData} /></div>
      </div>
      {list.loading && !list.rows.length ? <Loading /> : !list.rows.length ? <EmptyState title={t('mod.noData')} /> : <LedgerTable rows={list.rows} />}
      <Pagination meta={list.meta} onPage={list.setPage} onLimit={list.setLimit} />
    </Card>
  );
}

/* ======================================================================
 * DIGITAL ACCESS (separate from the physical store)
 * ==================================================================== */
function Digital() {
  const { t, i18n } = useTranslation();
  const [by, setBy] = useState('material');
  const [batch, setBatch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rows, setRows] = useState(null);
  useEffect(() => {
    setRows(null);
    api.get('/books/digital', { params: { by, batch: batch || undefined, from: from || undefined, to: to || undefined } }).then((r) => setRows(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, [by, batch, from, to]);
  const name = (r) => (by === 'material' ? loc(r.info?.title, i18n.language) : `${r.info?.name || ''} ${r.info?.rollNo ? `(${r.info.rollNo})` : ''}`);
  return (
    <Card bodyClass="p-0">
      <p className="border-b border-slate-100 bg-sky-50 px-3 py-2 text-xs text-sky-800">{t('books.dig.sub')}</p>
      <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
        {['material', 'student'].map((v) => <button key={v} onClick={() => setBy(v)} className={cx('rounded-full px-4 py-1.5 text-sm', by === v ? 'bg-brand-700 text-white' : 'bg-white ring-1 ring-slate-200')}>{t(v === 'material' ? 'books.dig.byMaterial' : 'books.dig.byStudent')}</button>)}
        <div className="w-full sm:w-48"><BatchSelect includeAll value={batch} onChange={setBatch} /></div>
        <input type="date" className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t('mod.from')} />
        <input type="date" className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('mod.to')} />
        {rows && <div className="ml-auto"><ExportMenu title={t('books.tabs.digital')} filename="digital-access" getData={async () => ({ headers: [by === 'material' ? t('books.dig.materials') : t('mod.student'), t('books.dig.opens'), t('books.dig.downloads'), by === 'material' ? t('books.dig.students') : t('books.dig.materials'), t('books.dig.last')], rows: rows.map((r) => [name(r), r.opens, r.downloads, r.count, fmtDateTime(r.lastAt)]) })} /></div>}
      </div>
      {!rows ? <Loading /> : !rows.length ? <EmptyState title={t('mod.noData')} /> : (
        <div className="overflow-x-auto"><table className="w-full text-sm"><Th cols={[by === 'material' ? t('books.dig.materials') : t('mod.student'), t('books.dig.opens'), t('books.dig.downloads'), by === 'material' ? t('books.dig.students') : t('books.dig.materials'), t('books.dig.last')]} />
          <tbody className="divide-y divide-slate-100">{rows.map((r) => <tr key={r._id}><td className="px-3 py-2 font-medium">{name(r) || '—'}</td><td className="px-3 py-2">{r.opens}</td><td className="px-3 py-2">{r.downloads}</td><td className="px-3 py-2">{r.count}</td><td className="px-3 py-2 text-xs">{fmtDateTime(r.lastAt)}</td></tr>)}</tbody></table></div>
      )}
    </Card>
  );
}

/* ======================================================================
 * PAGE
 * ==================================================================== */
export default function Books() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'overview';
  const go = useCallback((k) => setParams((p) => { p.set('tab', k); if (k !== 'student') p.delete('student'); return p; }, { replace: true }), [setParams]);
  const body = useMemo(() => ({ overview: <Overview go={go} />, items: <Items />, purchases: <Purchases />, issue: <IssuePanel />, history: <HistoryTab />, student: <StudentTab />, reports: <Reports />, ledger: <Ledger />, digital: <Digital /> })[tab], [tab, go]);
  return (
    <div className="fade-in space-y-5">
      <PageHeader title={t('nav.books')} subtitle={t('books.sub')} />
      <div className="flex flex-wrap gap-2">
        {TABS.map((k) => (
          <button key={k} type="button" onClick={() => go(k)} className={cx('rounded-full px-4 py-1.5 text-sm font-medium transition', tab === k ? 'bg-brand-700 text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-orange-50')}>
            {t(`books.tabs.${k}`)}
          </button>
        ))}
      </div>
      {body}
    </div>
  );
}
