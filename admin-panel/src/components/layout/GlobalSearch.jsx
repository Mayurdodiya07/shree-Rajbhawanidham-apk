import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { NAV } from './nav';
import { Spinner } from '../ui';
import { cx, loc } from '../../utils/format';

export default function GlobalSearch() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { isAdmin, user } = useAuth();
  const [q, setQ] = useState('');
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const input = useRef(null);
  const reqId = useRef(0);

  // Sidebar modules matched by name in any language (so "fees", "ફી" and "फीस" all find the Fees module)
  const modules = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (term.length < 2) return [];
    const langs = ['en', 'gu', 'hi'];
    const items = [];
    NAV.forEach((section) =>
      section.items
        .filter((i) => (!i.adminOnly || isAdmin) && (!i.perm || isAdmin || user?.[i.perm]))
        .forEach((i) => {
          const names = langs.map((lng) => i18n.t(`nav.${i.key}`, { lng }));
          if (names.some((n) => String(n).toLowerCase().includes(term))) {
            items.push({ id: i.to, title: i18n.t(`nav.${i.key}`), sub: i18n.t(`nav.g.${section.group}`), to: i.to });
          }
        })
    );
    return items;
  }, [q, isAdmin, i18n, i18n.language]);

  const allGroups = useMemo(() => (modules.length ? [{ type: 'modules', items: modules }, ...groups] : groups), [modules, groups]);

  const flat = useMemo(() => allGroups.flatMap((g) => g.items.map((item) => ({ ...item, type: g.type }))), [allGroups]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setGroups([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const id = ++reqId.current;
    const timer = setTimeout(() => {
      api
        .get('/search', { params: { q: term } })
        .then((r) => {
          if (id !== reqId.current) return;
          setGroups(r.data.data);
          setActive(0);
        })
        .catch(() => id === reqId.current && setGroups([]))
        .finally(() => id === reqId.current && setLoading(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    const shortcut = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', shortcut);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);

  const go = (item) => {
    setOpen(false);
    setQ('');
    navigate(item.to);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      setOpen(false);
      input.current?.blur();
    } else if (e.key === 'ArrowDown' && flat.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % flat.length);
    } else if (e.key === 'ArrowUp' && flat.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + flat.length) % flat.length);
    } else if (e.key === 'Enter' && flat[active]) {
      e.preventDefault();
      go(flat[active]);
    }
  };

  const term = q.trim();
  let index = -1;

  return (
    <div className="relative w-full max-w-md" ref={box}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={t('gs.placeholder')}
        className="input rounded-full border-orange-200 bg-white pl-9 pr-9 shadow-sm sm:pr-16"
        aria-label={t('gs.placeholder')}
        autoComplete="off"
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2">
        {loading ? (
          <Spinner className="h-4 w-4 text-slate-400" />
        ) : q ? (
          <button
            type="button"
            className="text-slate-400 hover:text-slate-700"
            onClick={() => {
              setQ('');
              input.current?.focus();
            }}
            aria-label={t('common.clear')}
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <kbd className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:inline">Ctrl K</kbd>
        )}
      </span>

      {open && term.length >= 2 && (
        <div className="fade-in fixed inset-x-3 top-16 z-40 max-h-[70vh] sm:absolute sm:inset-x-0 sm:top-full sm:mt-2 overflow-y-auto rounded-xl border border-orange-100 bg-white py-1 shadow-xl">
          {!loading && allGroups.length === 0 && <p className="px-4 py-6 text-center text-sm text-slate-500">{t('gs.none', { q: term })}</p>}
          {allGroups.map((g) => (
            <div key={g.type}>
              <p className="bg-orange-50/60 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-brand-700">{t(`gs.g.${g.type}`)}</p>
              <ul>
                {g.items.map((item) => {
                  index += 1;
                  const i = index;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onMouseEnter={() => setActive(i)}
                        onClick={() => go(item)}
                        className={cx('flex w-full items-center justify-between gap-3 px-4 py-2 text-left', active === i ? 'bg-orange-50' : 'hover:bg-orange-50')}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-900">{loc(item.title, i18n.language)}</span>
                          {item.sub && <span className="block truncate text-xs text-slate-500">{item.sub}</span>}
                        </span>
                        {item.badge && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{item.badge}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
