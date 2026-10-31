import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ClipboardCheck, PenLine, QrCode } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { cx, fmtMoney, timeAgo } from '../../utils/format';

const ICONS = { admission: ClipboardCheck, payment: QrCode, answer: PenLine };
const TONES = { admission: 'bg-orange-100 text-orange-700', payment: 'bg-emerald-100 text-emerald-700', answer: 'bg-sky-100 text-sky-700' };
const POLL_MS = 30000;
const SEEN_KEY = 'rbsd_notif_seen';

const readSeen = () => {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
};

/**
 * Header bell for office staff. It lists what is waiting for action (new admissions, payment screenshots,
 * answers to evaluate), shows a badge for anything newer than the last time the list was opened, pops a toast
 * when something new arrives while the panel is open, and each row opens the page where it is handled.
 */
export default function NotificationBell() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], pending: { total: 0 } });
  const [seenAt, setSeenAt] = useState(readSeen);
  const ref = useRef(null);
  const known = useRef(null); // ids already shown, so the toast fires only for genuinely new ones

  const go = useCallback(
    (link) => {
      setOpen(false);
      navigate(link);
    },
    [navigate]
  );

  const load = useCallback(async () => {
    try {
      const res = await api.get('/notifications');
      const next = res.data.data;
      setData(next);
      const ids = new Set(next.items.map((i) => i.id));
      if (known.current) {
        const fresh = next.items.filter((i) => !known.current.has(i.id));
        if (fresh.length) {
          const first = fresh[0];
          toast.custom(
            (tt) => (
              <button
                type="button"
                onClick={() => {
                  toast.dismiss(tt.id);
                  go(first.link);
                }}
                className={cx('flex max-w-sm items-center gap-3 rounded-xl border border-orange-200 bg-white px-4 py-3 text-left shadow-lg', tt.visible ? 'fade-in' : 'opacity-0')}
              >
                <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', TONES[first.type])}>
                  {(() => {
                    const Icon = ICONS[first.type] || Bell;
                    return <Icon className="h-4 w-4" />;
                  })()}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">{fresh.length > 1 ? t('notif.newToast', { count: fresh.length }) : t(`notif.${first.type}`)}</span>
                  <span className="block truncate text-xs text-slate-500">{first.name}</span>
                </span>
              </button>
            ),
            { duration: 8000 }
          );
        }
      }
      known.current = ids;
    } catch {
      /* offline or signed out: keep the last list */
    }
  }, [go, t]);

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const unread = data.items.filter((i) => new Date(i.at).getTime() > seenAt).length;

  const markRead = () => {
    const now = Date.now();
    setSeenAt(now);
    try {
      localStorage.setItem(SEEN_KEY, String(now));
    } catch {
      /* ignore */
    }
  };

  const toggle = () => {
    setOpen((o) => !o);
    if (!open) load();
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={toggle} className="icon-btn relative text-slate-600" aria-label={t('notif.title')} aria-expanded={open} title={t('notif.title')}>
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fade-in absolute right-0 z-40 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">{t('notif.title')}</p>
              {data.pending.total > 0 && <p className="text-xs text-slate-500">{t('notif.pending', { count: data.pending.total })}</p>}
            </div>
            {unread > 0 && (
              <button type="button" onClick={markRead} className="text-xs font-medium text-brand-700 hover:underline">
                {t('notif.markRead')}
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {data.items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-500">{t('notif.empty')}</p>
            ) : (
              data.items.map((i) => {
                const Icon = ICONS[i.type] || Bell;
                const isNew = new Date(i.at).getTime() > seenAt;
                return (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => go(i.link)}
                    className={cx('flex w-full items-start gap-3 border-b border-slate-50 px-4 py-3 text-left transition hover:bg-slate-50', isNew && 'bg-orange-50/60')}
                  >
                    <span className={cx('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', TONES[i.type])}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900">{t(`notif.${i.type}`)}</span>
                        {isNew && <span className="h-2 w-2 rounded-full bg-red-500" />}
                      </span>
                      <span className="block truncate text-sm text-slate-600">
                        {i.name}
                        {i.amount ? ` · ${fmtMoney(i.amount)}` : ''}
                      </span>
                      <span className="block text-xs text-slate-400">
                        {[i.ref, timeAgo(i.at, i18n.language)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
