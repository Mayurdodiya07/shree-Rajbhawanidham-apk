import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, ClipboardList, FileText, GraduationCap, Layers, LayoutDashboard, ListChecks, Library, LogOut,
  Megaphone, Menu, MessageSquareText, PanelLeftClose, PanelLeftOpen, PenLine, Route, UserCog, UserRound, Users, Wallet, X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import api, { errMsg } from '../../api/client';
import { Avatar } from '../ui';
import { ConfirmDialog } from '../ui/Modal';
import LanguageSwitcher from './LanguageSwitcher';
import GlobalSearch from './GlobalSearch';
import NotificationBell from './NotificationBell';
import AiAssistant from './AiAssistant';
import { NAV } from './nav';
import Breadcrumbs, { CrumbProvider } from './Breadcrumbs';
import { cx, fmtDate, fmtMoney, loc } from '../../utils/format';


function Brand({ collapsed, onToggle, onNavigate }) {
  const { t } = useTranslation();
  return (
    <div className={cx('flex shrink-0 border-b border-white/10', collapsed ? 'flex-col items-center gap-1 py-3' : 'h-16 items-center gap-2 px-3')}>
      <Link to="/" onClick={onNavigate} className={cx('flex min-w-0 items-center gap-3 rounded-lg', !collapsed && 'flex-1')} title={t('nav.dashboard')}>
        <img src="/logo.png?v=3" alt={t('app.name')} className="h-10 w-10 shrink-0 rounded-full bg-white/10 object-cover ring-2 ring-gold-300/60" />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="text-[14px] font-bold leading-tight text-white">{t('app.name')}</p>
            <p className="truncate text-xs text-gold-300">{t('app.admin')}</p>
          </div>
        )}
      </Link>
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}
        </button>
      )}
    </div>
  );
}

function LogoutButton({ collapsed, onClick }) {
  const { t } = useTranslation();
  return (
    <div className="shrink-0 border-t border-white/10 p-3">
      <button
        type="button"
        onClick={onClick}
        title={collapsed ? t('auth.signOut') : undefined}
        className={cx(
          'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-white/80 transition hover:bg-red-500/20 hover:text-white',
          collapsed && 'justify-center px-0'
        )}
      >
        <LogOut className="h-[18px] w-[18px] shrink-0" />
        {!collapsed && <span>{t('auth.signOut')}</span>}
      </button>
    </div>
  );
}

function SidebarNav({ collapsed, onNavigate }) {
  const { t } = useTranslation();
  const { isAdmin, user } = useAuth();
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {NAV.map((section) => {
        const items = section.items.filter((i) => (!i.adminOnly || isAdmin) && (!i.perm || isAdmin || user?.[i.perm]));
        if (!items.length) return null;
        return (
          <div key={section.group}>
            {section.group === 'overview' ? null : !collapsed ? (
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">{t(`nav.g.${section.group}`)}</p>
            ) : (
              <div className="mx-3 mb-2 border-t border-white/10" />
            )}
            <ul className="space-y-0.5">
              {items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    title={collapsed ? t(`nav.${item.key}`) : undefined}
                    className={({ isActive }) =>
                      cx(
                        'group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition',
                        collapsed && 'justify-center px-0',
                        isActive ? 'bg-white font-semibold text-brand-700 shadow-sm' : 'text-white/75 hover:bg-white/10 hover:text-white'
                      )
                    }
                  >
                    <item.icon className="h-5 w-5 shrink-0" />
                    {!collapsed && <span className="truncate">{t(`nav.${item.key}`)}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

const isoDay = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** One line of the day summary; with `to` it opens that page (and closes the calendar) */
function DayRow({ icon: Icon, tone, children, to, onOpen }) {
  const inner = (
    <>
      <Icon className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', tone)} />
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {to && <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-brand-500" />}
    </>
  );
  return (
    <li>
      {to ? (
        <Link to={to} onClick={onOpen} className="group -mx-1.5 flex items-start gap-2 rounded-md px-1.5 py-0.5 text-xs text-slate-600 transition hover:bg-orange-50 hover:text-brand-700">
          {inner}
        </Link>
      ) : (
        <div className="flex items-start gap-2 text-xs text-slate-600">{inner}</div>
      )}
    </li>
  );
}

function DaySummary({ iso, onClose, onOpen }) {
  const { t, i18n } = useTranslation();
  const { isAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    api.get('/dashboard/day', { params: { date: iso } }).then((r) => live && setData(r.data.data)).catch((e) => live && setError(errMsg(e)));
    return () => {
      live = false;
    };
  }, [iso]);

  const lang = i18n.language;
  const total = data ? data.events.length + data.notices.length + data.payments.length + data.newStudents.length + data.attempts.length + data.tests.length + data.submissions.length : 0;

  return (
    <div className="mt-3 border-t border-orange-100 pt-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-800">{fmtDate(`${iso}T00:00:00`)}</p>
        <button type="button" onClick={onClose} className="icon-btn h-6 w-6" aria-label={t('common.close')}><X className="h-3.5 w-3.5" /></button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {!data && !error && <p className="text-xs text-slate-400">{t('common.loading')}</p>}
      {data && total === 0 && <p className="py-2 text-center text-xs text-slate-500">{t('cal.nothing')}</p>}
      {data && total > 0 && (
        <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
          {data.events.map((e) => <DayRow key={e._id} icon={CalendarDays} tone="text-sky-500" to="/events" onOpen={onOpen}>{loc(e.title, lang)} · {new Date(e.startAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</DayRow>)}
          {data.notices.map((n) => <DayRow key={n._id} icon={Megaphone} tone="text-amber-500" to="/notices" onOpen={onOpen}>{loc(n.title, lang)}</DayRow>)}
          {data.tests.map((x) => <DayRow key={x._id} icon={ClipboardList} tone="text-rose-500" to={`/tests/${x._id}/results`} onOpen={onOpen}>{loc(x.title, lang)}</DayRow>)}
          {data.payments.length > 0 && <DayRow icon={Wallet} tone="text-emerald-600" to={isAdmin ? `/receipts?date=${iso}` : undefined} onOpen={onOpen}>{t('cal.fees', { count: data.payments.length })}: <b>{fmtMoney(data.collected)}</b></DayRow>}
          {data.newStudents.map((x) => <DayRow key={x._id} icon={GraduationCap} tone="text-brand-500" to={`/students/${x._id}`} onOpen={onOpen}>{t('cal.joined')}: {x.name}</DayRow>)}
          {data.attempts.length > 0 && (() => {
            const ids = [...new Set(data.attempts.map((a) => a.test?._id).filter(Boolean))];
            return <DayRow icon={ClipboardList} tone="text-violet-500" to={ids.length === 1 ? `/tests/${ids[0]}/results` : '/tests'} onOpen={onOpen}>{t('cal.attempts', { count: data.attempts.length })}</DayRow>;
          })()}
          {data.submissions.length > 0 && <DayRow icon={PenLine} tone="text-slate-500" to="/evaluations" onOpen={onOpen}>{t('cal.submissions', { count: data.submissions.length })}</DayRow>}
        </ul>
      )}
    </div>
  );
}

function MiniCalendar({ today, onClose }) {
  const [view, setView] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(() => isoDay(today.getFullYear(), today.getMonth(), today.getDate()));
  const y = view.getFullYear();
  const m = view.getMonth();
  const lead = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const isToday = (d) => d === today.getDate() && m === today.getMonth() && y === today.getFullYear();
  return (
    <div className="fade-in absolute left-0 top-full z-40 mt-2 w-80 rounded-xl border border-orange-100 bg-white p-3 shadow-lg">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className="icon-btn" onClick={() => setView(new Date(y, m - 1, 1))} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" className="text-sm font-semibold text-slate-800 hover:text-brand-600" onClick={() => setView(new Date(today.getFullYear(), today.getMonth(), 1))}>
          {view.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
        </button>
        <button type="button" className="icon-btn" onClick={() => setView(new Date(y, m + 1, 1))} aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => <span key={d} className="py-1 font-semibold text-slate-400">{d}</span>)}
        {cells.map((d, i) =>
          d ? (
            <button
              key={i}
              type="button"
              onClick={() => setSelected(isoDay(y, m, d))}
              className={cx(
                'rounded-lg py-1.5 text-sm transition',
                selected === isoDay(y, m, d) ? 'bg-brand-500 font-semibold text-white' : isToday(d) ? 'bg-orange-100 font-semibold text-brand-700' : 'text-slate-700 hover:bg-orange-50'
              )}
            >
              {d}
            </button>
          ) : (
            <span key={i} />
          )
        )}
      </div>
      {selected && <DaySummary iso={selected} onClose={() => setSelected('')} onOpen={onClose} />}
    </div>
  );
}

function DateTimePill() {
  const [now, setNow] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const date = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="relative hidden xl:block" ref={ref}>
      <div className="flex items-center gap-3 rounded-full border border-orange-200 bg-white px-4 py-1.5 text-sm text-slate-700 shadow-sm">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2 rounded-md transition hover:text-brand-600">
          <CalendarDays className="h-4 w-4 text-brand-500" />{date}
        </button>
        <span className="h-5 w-px bg-orange-200" />
        <span className="flex items-center gap-2"><Clock className="h-4 w-4 text-brand-500" />{time}</span>
      </div>
      {open && <MiniCalendar today={now} onClose={() => setOpen(false)} />}
    </div>
  );
}

function UserMenu({ onLogout }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg p-1 pr-2 transition hover:bg-slate-100">
        <Avatar name={user?.name} />
        <span className="hidden text-left leading-tight sm:block">
          <span className="block max-w-36 truncate text-sm font-semibold text-slate-800">{user?.name}</span>
          <span className="block text-xs text-slate-500">{t(`enums.role.${user?.role}`)}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
      </button>
      {open && (
        <div className="fade-in absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-semibold text-slate-800">{user?.name}</p>
            <p className="truncate text-xs text-slate-500">{user?.email || user?.phone}</p>
          </div>
          <NavLink to="/profile" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
            <UserRound className="h-4 w-4 text-slate-400" /> {t('nav.profile')}
          </NavLink>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex w-full items-center gap-2.5 border-t border-slate-100 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50"
          >
            <LogOut className="h-4 w-4" /> {t('auth.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

export default function AppLayout() {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('rbsd_sidebar') === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(() => {
    try {
      localStorage.setItem('rbsd_sidebar', collapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  const doLogout = () => {
    logout();
    toast.success(t('auth.loggedOut'));
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#fffaf5]">
      {/* Desktop sidebar */}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-30 hidden flex-col bg-gradient-to-b from-brand-700 to-brand-800 transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[72px]' : 'w-72'
        )}
      >
        <Brand collapsed={collapsed} />
        <SidebarNav collapsed={collapsed} />
        <LogoutButton collapsed={collapsed} onClick={() => setConfirmLogout(true)} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[45] lg:hidden">
          <div className="fade-in absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="fade-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-gradient-to-b from-brand-700 to-brand-800 shadow-2xl">
            <div className="relative">
              <Brand collapsed={false} onNavigate={() => setMobileOpen(false)} />
              <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 text-white/70 hover:text-white" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
            <LogoutButton
              collapsed={false}
              onClick={() => {
                setMobileOpen(false);
                setConfirmLogout(true);
              }}
            />
          </aside>
        </div>
      )}

      <div className={cx('transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-72')}>
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-orange-100 bg-white/90 px-3 backdrop-blur sm:gap-3 sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="icon-btn text-brand-600"
              onClick={() => (window.matchMedia('(min-width: 1024px)').matches ? setCollapsed((c) => !c) : setMobileOpen(true))}
              aria-label="Toggle menu"
            >
              <Menu className="h-6 w-6" />
            </button>
            <p className="hidden whitespace-nowrap text-[28px] font-bold text-brand-900 2xl:block">{t('app.name')}</p>
          </div>
          <div className="flex min-w-0 flex-1 justify-center sm:px-2"><GlobalSearch /></div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <DateTimePill />
            <AiAssistant />
            <NotificationBell />
            <LanguageSwitcher />
            <UserMenu onLogout={() => setConfirmLogout(true)} />
          </div>
        </header>

        {/* bottom padding: the last content on any page can scroll above the floating AI assistant button */}
        <main className="mx-auto w-full max-w-[1400px] px-3 pb-28 pt-4 sm:px-6 sm:pt-6">
          <CrumbProvider>
            <Breadcrumbs />
            <Outlet />
          </CrumbProvider>
        </main>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={doLogout}
        danger={false}
        title={t('auth.logoutTitle')}
        message={t('auth.logoutMsg')}
        confirmLabel={t('auth.signOut')}
      />
    </div>
  );
}
