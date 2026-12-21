import { useTranslation } from 'react-i18next';
import { cx } from '../../utils/format';

/** IST calendar day (YYYY-MM-DD), the same day key the backend uses */
export const istDay = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** 3725 -> "1h 2m", 300 -> "5m", 0 -> "0m" */
export const fmtDur = (seconds) => {
  const m = Math.round((seconds || 0) / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim();
};
export const hours = (seconds) => Math.round(((seconds || 0) / 3600) * 10) / 10;
export const pctText = (v) => (v === null || v === undefined ? '—' : `${v}%`);

export const PRESETS = [7, 30, 90];

/** Date range filter: quick presets plus custom from / to (inclusive IST days) */
export function RangePicker({ value, onChange }) {
  const { t } = useTranslation();
  const today = istDay();
  const preset = PRESETS.find((n) => value.to === today && value.from === addDays(today, -(n - 1)));
  return (
    <div className="flex flex-wrap items-center gap-2">
      {PRESETS.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange({ from: addDays(today, -(n - 1)), to: today })}
          className={cx('rounded-full px-3 py-1.5 text-sm font-semibold ring-1', preset === n ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-orange-50')}
        >
          {t('plus.act.lastN', { n })}
        </button>
      ))}
      <input type="date" className="input h-9 w-auto py-1 text-sm" max={value.to} value={value.from} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} aria-label={t('plus.act.from')} />
      <span className="text-slate-400">–</span>
      <input type="date" className="input h-9 w-auto py-1 text-sm" min={value.from} max={today} value={value.to} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} aria-label={t('plus.act.to')} />
    </div>
  );
}

/** Small labelled number tile */
export function Tile({ label, value, sub, tone = 'slate' }) {
  const tones = { slate: 'text-slate-900', brand: 'text-brand-700', green: 'text-emerald-700', red: 'text-red-600', blue: 'text-blue-700' };
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={cx('mt-1 text-xl font-bold', tones[tone])}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}
