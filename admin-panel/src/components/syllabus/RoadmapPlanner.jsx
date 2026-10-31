import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, ClipboardList, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { cx, fmtDate, loc, toDateInput } from '../../utils/format';
import Modal from '../ui/Modal';
import { Badge, Spinner } from '../ui';
import useTree from './useTree';
import TopicPicker from './TopicPicker';

const PRIORITY_TONE = { low: 'slate', medium: 'amber', high: 'red' };
const KIND_ICON = { study: BookOpen, revision: RotateCcw, test: ClipboardList };

/** Plan one quarter: put syllabus topics (study / revision) and tests into months and weeks */
export default function RoadmapPlanner({ quarter, onClose, onChanged }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const tree = useTree();
  const [items, setItems] = useState(null);
  const [month, setMonth] = useState(0); // 0 = whole quarter, 1-3
  const [week, setWeek] = useState(-1); // -1 = every week of the month
  const [sel, setSel] = useState(() => new Set());
  const [assign, setAssign] = useState(null); // { kind }
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/roadmap/plan', { params: { quarter: quarter._id } });
      setItems(res.data.data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, [quarter._id]);
  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c = { 0: 0, 1: 0, 2: 0, 3: 0 };
    (items || []).forEach((i) => (c[i.month] += 1));
    return c;
  }, [items]);

  const visible = (items || []).filter((i) => i.month === month && (week < 0 || month === 0 || i.week === week));
  const byWeek = {};
  visible.forEach((i) => (byWeek[i.week] = byWeek[i.week] || []).push(i));

  const done = () => {
    setSel(new Set());
    load();
    onChanged?.();
  };
  const removeSel = async () => {
    setBusy(true);
    try {
      await api.post('/roadmap/items/delete', { ids: [...sel] });
      toast.success(t('common.deleted'));
      done();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const label = (i) => {
    if (i.kind === 'test') return i.test ? loc(i.test.title, lang) : '—';
    const tp = i.topic;
    return tp ? `${i.subject ? loc(i.subject.name, lang) : ''}${i.chapter ? ` › ${loc(i.chapter.name, lang)}` : ''} › ${loc(tp.name, lang)}` : '—';
  };

  return (
    <Modal open onClose={onClose} size="xl" title={`${t('syl.planQuarter')} · Q${quarter.quarterNo} ${loc(quarter.title, lang)}`} subtitle={t('syl.planHint')}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[0, 1, 2, 3].map((m) => (
          <button key={m} type="button" onClick={() => { setMonth(m); setWeek(-1); }} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium', month === m ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
            {m === 0 ? t('syl.wholeQuarter') : t('syl.monthN', { n: m })} <span className="opacity-70">({counts[m]})</span>
          </button>
        ))}
        {month > 0 && (
          <select className="input ml-auto w-36" value={week} onChange={(e) => setWeek(Number(e.target.value))}>
            <option value={-1}>{t('syl.allWeeks')}</option>
            {[0, 1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{w === 0 ? t('syl.wholeMonth') : t('syl.weekN', { n: w })}</option>)}
          </select>
        )}
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setAssign({ kind: 'study' })}><Plus className="h-4 w-4" /> {t('syl.assignTopics')}</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setAssign({ kind: 'revision' })}><RotateCcw className="h-4 w-4" /> {t('syl.addRevision')}</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setAssign({ kind: 'test' })}><ClipboardList className="h-4 w-4" /> {t('syl.addPracticeTest')}</button>
        {sel.size > 0 && (
          <button type="button" className="btn btn-danger btn-sm ml-auto" disabled={busy} onClick={removeSel}><Trash2 className="h-4 w-4" /> {t('syl.removeSelected', { count: sel.size })}</button>
        )}
      </div>

      {!items ? (
        <div className="flex justify-center p-8 text-brand-700"><Spinner className="h-6 w-6" /></div>
      ) : visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">{t('syl.nothingPlanned')}</p>
      ) : (
        <div className="space-y-4">
          {Object.keys(byWeek).sort((a, b) => a - b).map((w) => (
            <section key={w}>
              {month > 0 && <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{Number(w) === 0 ? t('syl.wholeMonth') : t('syl.weekN', { n: w })}</h4>}
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {byWeek[w].map((i) => {
                  const Icon = KIND_ICON[i.kind];
                  return (
                    <li key={i._id} className="flex items-center gap-3 px-3 py-2">
                      <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={sel.has(i._id)} onChange={() => toggle(i._id)} />
                      <Icon className={cx('h-4 w-4 shrink-0', i.kind === 'test' ? 'text-violet-600' : i.kind === 'revision' ? 'text-sky-600' : 'text-brand-700')} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{label(i)}</p>
                        <p className="flex flex-wrap gap-x-3 text-xs text-slate-500">
                          {i.startDate && <span>{fmtDate(i.startDate)}{i.endDate ? ` → ${fmtDate(i.endDate)}` : ''}</span>}
                          {i.targetDate && <span>{t('syl.target')}: {fmtDate(i.targetDate)}</span>}
                          {i.studyHours > 0 && <span>{i.studyHours} h</span>}
                          {i.note && <span className="truncate">{i.note}</span>}
                        </p>
                      </div>
                      <Badge tone={PRIORITY_TONE[i.priority]}>{t(`syl.p_${i.priority}`)}</Badge>
                      <button type="button" className="icon-btn hover:text-brand-700" onClick={() => setEdit(i)}><Pencil className="h-4 w-4" /></button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {assign && <AssignModal quarter={quarter} kind={assign.kind} month={month} week={week} tree={tree} onClose={() => setAssign(null)} onSaved={() => { setAssign(null); done(); }} />}
      {edit && <EditItemModal item={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); done(); }} />}
    </Modal>
  );
}

function PlanFields({ v, set, showWhere = true }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {showWhere && (
        <>
          <div>
            <label className="label">{t('syl.month')}</label>
            <select className="input" value={v.month} onChange={(e) => set({ month: Number(e.target.value), week: 0 })}>
              <option value={0}>{t('syl.wholeQuarter')}</option>
              {[1, 2, 3].map((m) => <option key={m} value={m}>{t('syl.monthN', { n: m })}</option>)}
            </select>
          </div>
          <div>
            <label className="label">{t('syl.week')}</label>
            <select className="input" value={v.week} disabled={!v.month} onChange={(e) => set({ week: Number(e.target.value) })}>
              <option value={0}>{t('syl.wholeMonth')}</option>
              {[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{t('syl.weekN', { n: w })}</option>)}
            </select>
          </div>
        </>
      )}
      <div>
        <label className="label">{t('syl.priority')}</label>
        <select className="input" value={v.priority} onChange={(e) => set({ priority: e.target.value })}>
          {['low', 'medium', 'high'].map((p) => <option key={p} value={p}>{t(`syl.p_${p}`)}</option>)}
        </select>
      </div>
      <div><label className="label">{t('syl.startDate')}</label><input type="date" className="input" value={v.startDate} onChange={(e) => set({ startDate: e.target.value })} /></div>
      <div><label className="label">{t('syl.endDate')}</label><input type="date" className="input" value={v.endDate} onChange={(e) => set({ endDate: e.target.value })} /></div>
      <div><label className="label">{t('syl.target')}</label><input type="date" className="input" value={v.targetDate} onChange={(e) => set({ targetDate: e.target.value })} /></div>
      <div><label className="label">{t('syl.studyHours')}</label><input type="number" min="0" step="0.5" className="input" value={v.studyHours} onChange={(e) => set({ studyHours: e.target.value })} /></div>
      <div className="sm:col-span-2"><label className="label">{t('syl.note')}</label><input className="input" value={v.note} onChange={(e) => set({ note: e.target.value })} /></div>
    </div>
  );
}

function AssignModal({ quarter, kind, month, week, tree, onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const [topics, setTopics] = useState([]);
  const [test, setTest] = useState('');
  const [tests, setTests] = useState([]);
  const [saving, setSaving] = useState(false);
  const [v, setV] = useState({ month, week: week < 0 ? 0 : week, priority: 'medium', startDate: '', endDate: '', targetDate: '', studyHours: '', note: '' });
  const set = (p) => setV((x) => ({ ...x, ...p }));
  useEffect(() => {
    if (kind === 'test') api.get('/tests/options').then((r) => setTests(r.data.data)).catch(() => {});
  }, [kind]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.post('/roadmap/assign', { quarter: quarter._id, kind, topics, test, ...v });
      toast.success(res.data.message);
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };
  const ready = kind === 'test' ? Boolean(test) : topics.length > 0;
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={t(kind === 'test' ? 'syl.addPracticeTest' : kind === 'revision' ? 'syl.addRevision' : 'syl.assignTopics')}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={!ready || saving} onClick={save}>{saving && <Spinner className="h-4 w-4" />} {t('syl.assign')}</button>
        </>
      }
    >
      <div className="space-y-4">
        {kind === 'test' ? (
          <div>
            <label className="label">{t('nav.tests')}</label>
            <select className="input" value={test} onChange={(e) => setTest(e.target.value)}>
              <option value="">{t('common.select')}</option>
              {tests.map((x) => <option key={x._id} value={x._id}>{loc(x.title, i18n.language)} ({t(`enums.status.${x.status}`)})</option>)}
            </select>
          </div>
        ) : (
          <TopicPicker tree={tree} value={topics} onChange={setTopics} />
        )}
        <PlanFields v={v} set={set} />
      </div>
    </Modal>
  );
}

function EditItemModal({ item, onClose, onSaved }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [v, setV] = useState({ month: item.month, week: item.week, priority: item.priority, startDate: toDateInput(item.startDate), endDate: toDateInput(item.endDate), targetDate: toDateInput(item.targetDate), studyHours: item.studyHours || '', note: item.note || '' });
  const set = (p) => setV((x) => ({ ...x, ...p }));
  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/roadmap/items/${item._id}`, v);
      toast.success(t('common.saved'));
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('common.edit')} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>{t('common.cancel')}</button><button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving && <Spinner className="h-4 w-4" />} {t('common.save')}</button></>}>
      <PlanFields v={v} set={set} />
    </Modal>
  );
}
