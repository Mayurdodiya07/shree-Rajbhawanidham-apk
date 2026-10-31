import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { Card } from './ui';
import { cx, fmtDate, loc } from '../utils/format';

function Group({ title, icon: Icon, items, busy, onToggle, lang }) {
  const done = items.filter((i) => i.done).length;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <Icon className="h-4 w-4 text-brand-500" /> {title}
        </h3>
        <span className="text-xs font-semibold text-brand-700">{done}/{items.length}</span>
      </div>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-orange-100">
        <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
      </div>
      <ul className="space-y-1.5">
        {items.map((m) => (
          <li key={m.key}>
            <button
              type="button"
              disabled={busy === m.key}
              onClick={() => onToggle(m)}
              className={cx(
                'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition disabled:opacity-60',
                m.done ? 'border-emerald-200 bg-emerald-50/60' : 'border-orange-100 bg-white hover:bg-orange-50/50'
              )}
            >
              {m.done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />}
              <span className="min-w-0">
                <span className={cx('block text-sm font-medium', m.done ? 'text-slate-900' : 'text-slate-700')}>{loc(m.title, lang)}</span>
                <span className="block text-xs text-slate-500">{loc(m.detail, lang)}</span>
                {m.done && m.doneAt && <span className="mt-0.5 block text-xs text-emerald-700">✓ {fmtDate(m.doneAt)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function MilestoneTracker({ studentId }) {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    api.get(`/students/${studentId}/milestones`).then((r) => setItems(r.data.data)).catch((e) => toast.error(errMsg(e)));
  }, [studentId]);

  const toggle = async (m) => {
    setBusy(m.key);
    try {
      const { data } = await api.put(`/students/${studentId}/milestones/${m.key}`, { done: !m.done });
      setItems((list) => list.map((x) => (x.key === m.key ? { ...x, done: data.data.done, doneAt: data.data.doneAt } : x)));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  };

  if (!items) return null;
  const sorted = (g) => items.filter((i) => i.group === g).sort((a, b) => a.order - b.order);

  return (
    <Card title={t('ms.title')}>
      <div className="grid gap-6 lg:grid-cols-2">
        <Group title={t('ms.milestones')} icon={Trophy} items={sorted('milestone')} busy={busy} onToggle={toggle} lang={i18n.language} />
        <Group title={t('ms.day1')} icon={CheckCircle2} items={sorted('day1')} busy={busy} onToggle={toggle} lang={i18n.language} />
      </div>
    </Card>
  );
}
