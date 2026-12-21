import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ExternalLink, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import ResourcePage from '../components/ResourcePage';
import { EnumBadge, Spinner } from '../components/ui';
import { cx, fmtDateTime } from '../utils/format';

const LANGS = ['gu', 'hi', 'en'];
const f = (name, labelKey, type = 'text', extra = {}) => ({ name, labelKey, type, ...extra });

const LangBadge = ({ value }) => (
  <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-slate-700">{value === 'all' ? 'ALL' : value}</span>
);

const Link = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex max-w-[22rem] items-center gap-1 truncate text-brand-700 hover:underline" title={href}>
    <span className="truncate">{children || href}</span> <ExternalLink className="h-3 w-3 shrink-0" />
  </a>
);

/** What students currently see: pulled videos and headlines. Staff can hide items. */
function ItemsTab() {
  const { t } = useTranslation();
  const reloadRef = useRef(null);
  const toggle = async (row) => {
    try {
      await api.put(`/ca-items/${row._id}`, { isHidden: !row.isHidden });
      reloadRef.current?.();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };
  return (
    <ResourcePage
      titleKey="nav.currentAffairs" subKey="ca.itemsSub" endpoint="/ca-items" fields={[]} canWrite={false} hideEdit sort="-publishedAt"
      rowName={(r) => r.title}
      summaryItems={[
        { key: 'videos', labelKey: 'ca.videos', tone: 'red' },
        { key: 'news', labelKey: 'ca.news', tone: 'blue' },
        { key: 'hidden', labelKey: 'ca.hidden', tone: 'slate' },
      ]}
      filters={[
        { name: 'category', labelKey: 'ca.category', options: [{ value: 'video', label: t('ca.catVideo') }, { value: 'news', label: t('ca.catNews') }] },
        { name: 'language', labelKey: 'ca.language', optionsGroup: 'lectureLang', options: LANGS },
        { name: 'isHidden', labelKey: 'ca.hidden', options: [{ value: 'true', label: t('ca.hidden') }, { value: 'false', label: t('ca.show') }] },
      ]}
      columns={() => [
        {
          key: 'title', headerKey: 'ca.name',
          render: (r) => (
            <div className="flex items-center gap-3">
              {r.thumbnail ? <img src={r.thumbnail} alt="" loading="lazy" className="h-12 w-20 shrink-0 rounded-lg bg-slate-100 object-cover" /> : <span className="h-12 w-20 shrink-0 rounded-lg bg-slate-100" />}
              <div className="min-w-0 max-w-md">
                <p className={cx('line-clamp-2 font-medium', r.isHidden ? 'text-slate-400 line-through' : 'text-slate-900')}>{r.title}</p>
                <p className="truncate text-xs text-slate-500">{r.sourceName || r.source?.title}</p>
              </div>
            </div>
          ),
        },
        { key: 'cat', headerKey: 'ca.category', render: (r) => (r.category === 'video' ? t('ca.catVideo') : t('ca.catNews')) },
        { key: 'lang', headerKey: 'ca.language', render: (r) => <LangBadge value={r.language} /> },
        { key: 'when', headerKey: 'ca.published', render: (r) => fmtDateTime(r.publishedAt) },
        { key: 'open', headerKey: 'ca.link', render: (r) => <Link href={r.link}>{r.category === 'video' ? 'YouTube' : new URL(r.link).hostname.replace(/^www\./, '')}</Link> },
      ]}
      rowActions={(row, ctx) => {
        reloadRef.current = ctx.reload;
        return (
          <button type="button" className="icon-btn hover:text-brand-600" onClick={() => toggle(row)} title={row.isHidden ? t('ca.show') : t('ca.hide')} aria-label={row.isHidden ? t('ca.show') : t('ca.hide')}>
            {row.isHidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
        );
      }}
    />
  );
}

/** YouTube playlists / channels and news RSS feeds that fill the section automatically */
function SourcesTab() {
  const { t } = useTranslation();
  const reloadRef = useRef(null);
  const [busy, setBusy] = useState('');
  const kinds = useMemo(() => [{ value: 'youtube', label: t('ca.kindYoutube') }, { value: 'rss', label: t('ca.kindRss') }], [t]);
  const cats = useMemo(() => [{ value: 'video', label: t('ca.catVideo') }, { value: 'news', label: t('ca.catNews') }], [t]);
  const fields = useMemo(() => [
    f('title', 'ca.name', 'text', { required: true, placeholder: 'Daily Current Affairs' }),
    f('kind', 'ca.kind', 'select', { options: kinds, default: 'youtube', required: true }),
    f('url', 'ca.link', 'text', { required: true, span: 2, placeholder: 'https://www.youtube.com/playlist?list=…', hintKey: 'ca.youtubeHint' }),
    f('category', 'ca.category', 'select', { options: cats, default: 'video', required: true }),
    f('language', 'ca.language', 'select', { optionsGroup: 'lectureLang', options: LANGS, default: 'gu', required: true }),
    f('isActive', 'ca.active', 'checkbox', { default: true }),
  ], [kinds, cats]);

  const refresh = async (path, key) => {
    setBusy(key);
    try {
      const res = await api.post(path);
      (res.data.data?.lastError ? toast.error : toast.success)(res.data.message || t('ca.refreshed'));
      reloadRef.current?.();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <ResourcePage
      titleKey="ca.tabSources" subKey="ca.sourcesSub" endpoint="/ca-sources" fields={fields} formSize="lg" sort="category title" dateFilter={false}
      rowName={(r) => r.title}
      headerActions={() => (
        <button type="button" className="btn btn-outline" disabled={busy === 'all'} onClick={() => refresh('/ca-sources/refresh-all', 'all')}>
          {busy === 'all' ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />} {t('ca.refreshAll')}
        </button>
      )}
      filters={[
        { name: 'category', labelKey: 'ca.category', options: cats },
        { name: 'language', labelKey: 'ca.language', optionsGroup: 'lectureLang', options: LANGS },
      ]}
      columns={() => [
        {
          key: 'title', headerKey: 'ca.name',
          render: (r) => (
            <div className="min-w-0 max-w-sm">
              <p className="truncate font-medium text-slate-900">{r.title}</p>
              <Link href={r.url}>{r.url}</Link>
            </div>
          ),
        },
        { key: 'kind', headerKey: 'ca.kind', render: (r) => (r.kind === 'youtube' ? 'YouTube' : 'RSS') },
        { key: 'cat', headerKey: 'ca.category', render: (r) => (r.category === 'video' ? t('ca.catVideo') : t('ca.catNews')) },
        { key: 'lang', headerKey: 'ca.language', render: (r) => <LangBadge value={r.language} /> },
        { key: 'items', headerKey: 'ca.items', render: (r) => r.itemCount ?? 0 },
        {
          key: 'last', headerKey: 'ca.lastFetched',
          render: (r) => (
            <div>
              <p className="text-sm text-slate-700">{r.lastFetchedAt ? fmtDateTime(r.lastFetchedAt) : t('ca.never')}</p>
              {r.lastError && <p className="max-w-[14rem] truncate text-xs font-medium text-red-600" title={r.lastError}>{r.lastError}</p>}
            </div>
          ),
        },
        { key: 'active', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isActive ? 'active' : 'inactive'} /> },
      ]}
      rowActions={(row, ctx) => {
        reloadRef.current = ctx.reload;
        return (
          <button type="button" className="icon-btn hover:text-brand-600" onClick={() => refresh(`/ca-sources/${row._id}/refresh`, row._id)} title={t('ca.refreshOne')} aria-label={t('ca.refreshOne')}>
            {busy === row._id ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        );
      }}
    />
  );
}

/** Newspapers / free books the admin curates; students open them inside the app */
function LinksTab({ kind }) {
  const { t } = useTranslation();
  const langs = useMemo(() => ['all', ...LANGS], []);
  const fields = useMemo(() => [
    f('title', 'ca.name', 'text', { required: true, placeholder: kind === 'newspaper' ? 'Divya Bhaskar' : 'NCERT Textbooks' }),
    f('language', 'ca.language', 'select', { optionsGroup: 'lectureLang', options: langs, default: kind === 'newspaper' ? 'gu' : 'all', required: true }),
    f('url', 'ca.link', 'text', { required: true, span: 2, placeholder: 'https://…' }),
    f('description', 'ca.desc', 'text', { span: 2 }),
    f('order', 'ca.order', 'number', { default: 0 }),
    f('isActive', 'ca.active', 'checkbox', { default: true }),
  ], [kind, langs]);
  return (
    <ResourcePage
      key={kind}
      titleKey={kind === 'newspaper' ? 'ca.tabNewspapers' : 'ca.tabBooks'} subKey={kind === 'newspaper' ? 'ca.newspapersSub' : 'ca.booksSub'}
      endpoint="/reading-links" fields={fields} formSize="lg" sort="order" dateFilter={false}
      initialFilters={{ kind }}
      transform={(payload) => ({ ...payload, kind })}
      rowName={(r) => r.title}
      filters={[{ name: 'language', labelKey: 'ca.language', optionsGroup: 'lectureLang', options: langs }]}
      columns={() => [
        {
          key: 'title', headerKey: 'ca.name',
          render: (r) => (
            <div className="min-w-0 max-w-sm">
              <p className="truncate font-medium text-slate-900">{r.title}</p>
              {r.description && <p className="truncate text-xs text-slate-500">{r.description}</p>}
            </div>
          ),
        },
        { key: 'lang', headerKey: 'ca.language', render: (r) => <LangBadge value={r.language} /> },
        { key: 'url', headerKey: 'ca.link', render: (r) => <Link href={r.url} /> },
        { key: 'order', headerKey: 'ca.order', render: (r) => r.order },
        { key: 'active', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isActive ? 'active' : 'inactive'} /> },
      ]}
    />
  );
}

const TABS = ['items', 'sources', 'newspapers', 'books'];

export default function CurrentAffairsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState('items');
  const { search } = useLocation();
  useEffect(() => {
    const q = new URLSearchParams(search).get('tab');
    if (TABS.includes(q)) setTab(q);
  }, [search]);
  const labels = { items: t('ca.tabItems'), sources: t('ca.tabSources'), newspapers: t('ca.tabNewspapers'), books: t('ca.tabBooks') };
  return (
    <div>
      <div className="mb-4 inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
        {TABS.map((k) => (
          <button
            key={k} type="button" onClick={() => setTab(k)}
            className={cx('rounded-lg px-4 py-1.5 text-sm font-semibold transition', tab === k ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
          >
            {labels[k]}
          </button>
        ))}
      </div>
      {tab === 'items' ? <ItemsTab key="i" /> : tab === 'sources' ? <SourcesTab key="s" /> : <LinksTab key={tab} kind={tab === 'newspapers' ? 'newspaper' : 'book'} />}
    </div>
  );
}
