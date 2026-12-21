import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Eraser, Send, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api, { errMsg } from '../../api/client';
import { cx } from '../../utils/format';
import { Spinner } from '../ui';

const KEY = 'rbsd_ai_chat';
const load = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
};

/** Header icon + slide-over chat. The assistant knows how this admin panel works and the live institute numbers, and also answers general questions. */
export default function AiAssistant() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState(load);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const { pathname } = useLocation();
  // pages with a fixed action bar at the bottom (test builder) need the button lifted above it
  const lifted = /^\/tests\/(new|[^/]+\/edit)/.test(pathname);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-30)));
    } catch {
      /* ignore */
    }
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, open, busy]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const send = async (q) => {
    const message = (q ?? text).trim();
    if (!message || busy) return;
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m.filter((x) => !x.error), { role: 'user', text: message }]);
    setText('');
    setBusy(true);
    try {
      const res = await api.post('/ai/assistant', { message, history });
      setMsgs((m) => [...m, { role: 'assistant', text: res.data.data.answer }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', text: errMsg(e), error: true, retry: message }]);
    } finally {
      setBusy(false);
    }
  };

  const ideas = [t('syl.ai_idea1'), t('syl.ai_idea2'), t('syl.ai_idea3'), t('syl.ai_idea4')];

  return (
    <>
      {!open &&
        createPortal(
          <button
            type="button"
            onClick={() => setOpen(true)}
            title={t('syl.ai_assistant')}
            aria-label={t('syl.ai_assistant')}
            className={cx('group fixed right-4 z-40 flex h-12 w-12 items-center sm:right-5 sm:h-14 sm:w-14 justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-lg shadow-brand-900/30 ring-4 ring-white transition hover:scale-105 hover:shadow-xl', lifted ? 'bottom-24' : 'bottom-4 sm:bottom-5')}
          >
            <Sparkles className="h-6 w-6" />
            <span className="pointer-events-none absolute right-16 hidden whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white opacity-0 shadow transition group-hover:opacity-100 sm:block">{t('syl.ai_assistant')}</span>
          </button>,
          document.body
        )}

      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
            <div className="fade-in absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
            <aside className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
              <header className="flex items-center gap-3 border-b border-slate-100 bg-gradient-to-r from-brand-700 to-brand-800 px-4 py-3 text-white">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20"><Sparkles className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold leading-5">{t('syl.ai_assistant')}</p>
                  <p className="text-xs text-white/80">{t('syl.ai_assistantSub')}</p>
                </div>
                {msgs.length > 0 && <button type="button" className="icon-btn text-white/80 hover:bg-white/15 hover:text-white" title={t('syl.ai_newChat')} onClick={() => setMsgs([])}><Eraser className="h-4 w-4" /></button>}
                <button type="button" className="icon-btn text-white/80 hover:bg-white/15 hover:text-white" onClick={() => setOpen(false)} aria-label={t('common.close')}><X className="h-5 w-5" /></button>
              </header>

              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-4">
                {msgs.length === 0 && (
                  <div className="pt-6 text-center">
                    <Sparkles className="mx-auto h-9 w-9 text-brand-500" />
                    <p className="mt-2 text-sm text-slate-600">{t('syl.ai_assistantHello')}</p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {ideas.map((i) => (
                        <button key={i} type="button" className="rounded-full border border-brand-200 bg-white px-3 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-50" onClick={() => send(i)}>{i}</button>
                      ))}
                    </div>
                  </div>
                )}
                {msgs.map((m, i) => (
                  <div key={i} className={cx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                    <div className={cx('max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed', m.role === 'user' ? 'bg-brand-700 text-white' : m.error ? 'border border-red-200 bg-red-50 text-red-800' : 'border border-amber-200 bg-amber-50/70 text-slate-800')}>
                      {m.text}
                      {m.error && m.retry && <button type="button" className="mt-1 block text-xs font-semibold underline" onClick={() => send(m.retry)}>{t('syl.ai_retry')}</button>}
                    </div>
                  </div>
                ))}
                {busy && <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" /> {t('syl.ai_thinking')}</div>}
                <div ref={end} />
              </div>

              <footer className="border-t border-slate-100 bg-white p-3">
                <div className="flex items-end gap-2">
                  <textarea
                    className="input max-h-32 min-h-[42px] flex-1 resize-none py-2"
                    rows={1}
                    maxLength={1500}
                    placeholder={t('syl.ai_assistantPh')}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                  />
                  <button type="button" className="btn btn-primary h-[42px] px-3" disabled={busy || !text.trim()} onClick={() => send()} aria-label={t('syl.ai_ask')}><Send className="h-4 w-4" /></button>
                </div>
                <p className="mt-1.5 text-center text-[11px] text-slate-400">{t('syl.ai_assistantNote')}</p>
              </footer>
            </aside>
          </div>,
          document.body
        )}
    </>
  );
}
