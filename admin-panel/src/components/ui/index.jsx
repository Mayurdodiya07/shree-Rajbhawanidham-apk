import { Link } from 'react-router-dom';
import { ChevronRight, Inbox, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx, initials } from '../../utils/format';

export const Spinner = ({ className = 'h-5 w-5' }) => <Loader2 className={cx('animate-spin', className)} />;

export const PageLoader = () => (
  <div className="flex h-64 items-center justify-center text-brand-700">
    <Spinner className="h-8 w-8" />
  </div>
);

const TONES = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  amber: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  brand: 'bg-brand-50 text-brand-700 ring-brand-600/20',
  gold: 'bg-gold-50 text-gold-600 ring-gold-500/30',
};

export const Badge = ({ tone = 'slate', children, className }) => (
  <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone], className)}>
    {children}
  </span>
);

const STATUS_TONE = {
  active: 'green', published: 'green', paid: 'green', approved: 'green', rejected: 'red', evaluated: 'green', completed: 'blue', upcoming: 'blue',
  inactive: 'slate', draft: 'slate', closed: 'slate', pending: 'amber', partial: 'amber',
  normal: 'slate', important: 'amber', urgent: 'red', easy: 'green', medium: 'amber', hard: 'red',
  admin: 'brand', teacher: 'violet', student: 'blue',
};

/** Translated, colour-coded badge for any enum value. group = key under `enums.` */
export const EnumBadge = ({ group = 'status', value }) => {
  const { t } = useTranslation();
  if (!value) return <span className="text-slate-400">—</span>;
  return <Badge tone={STATUS_TONE[value] || 'slate'}>{t(`enums.${group}.${value}`, value)}</Badge>;
};

export const Avatar = ({ name, size = 'h-9 w-9', className }) => (
  <span className={cx('inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700', size, className)}>
    {initials(name) || '?'}
  </span>
);

export const EmptyState = ({ title, description, action }) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <Inbox className="h-6 w-6" />
      </span>
      <p className="font-semibold text-slate-700">{title || t('common.noData')}</p>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{description || t('common.noDataDesc')}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};

export const PageHeader = ({ title, subtitle, actions, back }) => (
  <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
    <div className="min-w-0">
      {back}
      <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const StatCard = ({ icon: Icon, label, value, hint, tone = 'brand', to }) => {
  const tones = {
    brand: 'bg-brand-50 text-brand-700',
    gold: 'bg-gold-100 text-gold-600',
    green: 'bg-emerald-50 text-emerald-600',
    blue: 'bg-sky-50 text-sky-600',
    violet: 'bg-violet-50 text-violet-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
    teal: 'bg-teal-50 text-teal-600',
  };
  // laid out by the card's own width (container query): stacked when narrow (two per row on a phone), side by side when wide
  const body = (
    <div className="flex w-full flex-col items-start gap-2.5 @[12rem]:flex-row @[12rem]:gap-4">
      <span className={cx('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full @[12rem]:h-12 @[12rem]:w-12', tones[tone])}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase leading-snug tracking-wide text-slate-500 @[12rem]:text-xs">{label}</p>
        <p className="mt-0.5 truncate text-xl font-bold text-slate-900 @[12rem]:text-2xl">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      {to && <ChevronRight className="absolute right-3 top-3 h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600 @[12rem]:static @[12rem]:mt-1" />}
    </div>
  );
  const layout = '@container relative p-3.5 sm:p-4';
  if (!to) return <div className={cx('card', layout)}>{body}</div>;
  return (
    <Link
      to={to}
      className={cx('card group transition', layout, 'hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300')}
    >
      {body}
    </Link>
  );
};

export const Card = ({ title, action, children, className, bodyClass = 'p-4' }) => (
  <section className={cx('card', className)}>
    {(title || action) && (
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        {action}
      </header>
    )}
    <div className={bodyClass}>{children}</div>
  </section>
);

export const Toggle = ({ checked, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cx(
      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
      checked ? 'bg-brand-700' : 'bg-slate-300',
      disabled && 'opacity-60'
    )}
  >
    <span className={cx('inline-block h-5 w-5 rounded-full bg-white shadow transition', checked ? 'translate-x-5' : 'translate-x-0.5')} />
  </button>
);
