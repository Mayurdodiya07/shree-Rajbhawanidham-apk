import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NAV } from './nav';

/**
 * Breadcrumb trail shown above every page: Dashboard › group › module › detail.
 * Built from the sidebar config (nav.js), so a new module gets a breadcrumb automatically.
 * Detail pages can give the last crumb a real name (student / batch name) with useCrumb(name).
 */
const CrumbContext = createContext({ label: '', setLabel: () => {} });

export function CrumbProvider({ children }) {
  const [label, setLabel] = useState('');
  const { pathname } = useLocation();
  useEffect(() => setLabel(''), [pathname]); // a new page starts without the previous page's name
  const value = useMemo(() => ({ label, setLabel }), [label]);
  return <CrumbContext.Provider value={value}>{children}</CrumbContext.Provider>;
}

/** Detail pages: show this text as the last breadcrumb (e.g. the student's name) */
export function useCrumb(text) {
  const { setLabel } = useContext(CrumbContext);
  useEffect(() => {
    if (text) setLabel(text);
  }, [text, setLabel]);
}

/** sub-pages that are not in the sidebar: [pattern, fallback label key] (the real name replaces it when the page sets one) */
const SUB_PAGES = [
  [/^\/students\/[^/]+$/, 'plus.bc.student'],
  [/^\/batches\/[^/]+\/setup$/, 'plus.bc.batchSetup'],
  [/^\/tests\/new$/, 'plus.bc.newTest'],
  [/^\/tests\/document\/new$/, 'plus.bc.newDocTest'],
  [/^\/tests\/[^/]+\/edit$/, 'plus.bc.editTest'],
  [/^\/tests\/[^/]+\/document$/, 'plus.bc.docTest'],
  [/^\/tests\/[^/]+\/results$/, 'plus.bc.results'],
];

export default function Breadcrumbs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { label } = useContext(CrumbContext);
  if (pathname === '/' || pathname === '') return null;

  const first = `/${pathname.split('/').filter(Boolean)[0] || ''}`;
  let section = null;
  let item = null;
  for (const s of NAV) {
    const hit = s.items.find((i) => i.to === first);
    if (hit) {
      section = s;
      item = hit;
      break;
    }
  }
  const sub = SUB_PAGES.find(([re]) => re.test(pathname));
  const crumbs = [];
  if (section && section.group !== 'overview') crumbs.push({ text: t(`nav.g.${section.group}`) });
  if (item) crumbs.push({ text: t(`nav.${item.key}`), to: sub ? item.to : undefined });
  if (sub) crumbs.push({ text: label || t(sub[1]) });
  if (!item && !sub) crumbs.push({ text: first === '/profile' ? t('plus.bc.profile') : t('plus.bc.notFound') });

  return (
    <nav aria-label={t('plus.bc.aria')} className="mb-3 overflow-x-auto">
      <ol className="flex min-w-max items-center gap-1 text-sm">
        <li>
          <Link to="/" className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium text-brand-700 hover:bg-orange-50 hover:underline">
            <Home className="h-4 w-4" /> {t('nav.dashboard')}
          </Link>
        </li>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={`${c.text}-${i}`} className="flex items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              {c.to ? (
                <Link to={c.to} className="rounded-md px-1.5 py-0.5 font-medium text-brand-700 hover:bg-orange-50 hover:underline">{c.text}</Link>
              ) : (
                <span className={last ? 'max-w-[40ch] truncate px-1.5 font-semibold text-slate-800' : 'px-1.5 text-slate-500'} aria-current={last ? 'page' : undefined}>
                  {c.text}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
