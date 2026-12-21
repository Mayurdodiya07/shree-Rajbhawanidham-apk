import { useEffect, useRef, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES } from '../../i18n';
import { cx } from '../../utils/format';

export default function LanguageSwitcher({ variant = 'light' }) {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const current = LANGUAGES.find((l) => l.code === i18n.language) || LANGUAGES[0];

  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cx(
          'inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium transition',
          variant === 'dark' ? 'text-white/90 hover:bg-white/10' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={current.label}
        title={current.label}
      >
        <Languages className="h-4 w-4" />
        <span className="hidden sm:inline">{current.label}</span>
      </button>
      {open && (
        <ul role="listbox" className="fade-in absolute right-0 z-40 mt-2 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {LANGUAGES.map((l) => (
            <li key={l.code}>
              <button
                type="button"
                role="option"
                aria-selected={l.code === i18n.language}
                onClick={() => {
                  i18n.changeLanguage(l.code);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
              >
                {l.label}
                {l.code === i18n.language && <Check className="h-4 w-4 text-brand-700" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
