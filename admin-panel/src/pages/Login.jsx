import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LockKeyhole, Mail, Smartphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { errMsg } from '../api/client';
import LanguageSwitcher from '../components/layout/LanguageSwitcher';
import { Spinner } from '../components/ui';
import GoogleSignIn from '../components/GoogleSignIn';
import { PHONE_LEN, isValidPhone, looksLikePhone, normalizePhone, typedPhone } from '../utils/phone';

export default function Login() {
  const { t } = useTranslation();
  const { user, login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (user) return <Navigate to={location.state?.from || '/'} replace />;

  const isPhone = looksLikePhone(identifier);

  const onIdentifierChange = (v) => setIdentifier(looksLikePhone(v) ? typedPhone(v) : v);
  const onIdentifierPaste = (e) => {
    const text = e.clipboardData.getData('text').trim();
    if (looksLikePhone(text)) {
      e.preventDefault();
      setIdentifier(normalizePhone(text).slice(0, PHONE_LEN));
    }
  };

  const run = async (action) => {
    setError('');
    setBusy(true);
    try {
      const u = await action();
      toast.success(`${t('auth.title')}, ${u.name}`);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.code === 'STAFF_ONLY' ? t('auth.staffOnly') : errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (isPhone && !isValidPhone(identifier)) return setError(t('common.phoneInvalid'));
    return run(() => login(identifier.trim(), password));
  };

  const onGoogle = (credential) => run(() => loginWithGoogle(credential));

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-brand-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-gold-500/10" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-[28rem] w-[28rem] rounded-full bg-white/5" />

        {/* Saraswati Mata */}
        <img
          src="/mataji.png"
          alt=""
          draggable={false}
          className="pointer-events-none absolute bottom-0 right-6 hidden h-[44vh] max-h-[460px] select-none drop-shadow-[0_10px_30px_rgba(0,0,0,0.35)] xl:block"
        />

        <div className="relative flex items-center gap-4">
          <img src="/logo.png?v=3" alt={t('app.name')} className="h-24 w-24 rounded-full shadow-lg ring-2 ring-gold-300/70" />
          <div>
            <p className="text-3xl font-bold leading-snug">{t('app.name')}</p>
            <p className="mt-0.5 text-base font-medium text-gold-300">{t('app.tagline')}</p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-gold-300">|| જય ભવાની ||</p>
          <h1 className="text-4xl font-bold leading-tight">{t('auth.heroTitle')}</h1>
          {/* Bhagavad Gita 2.47 - two half-verses; each splits into its two quarters where the panel is narrow */}
          <figure lang="sa" className="mt-10 border-l-2 border-gold-300/70 pl-6">
            <p className="font-sanskrit text-base text-gold-300">॥ श्रीमद्भगवद्गीता ॥</p>
            <blockquote className="mt-3 font-sanskrit text-[1.45rem] leading-[1.85] text-gold-50 xl:text-[1.6rem]">
              <p>
                <span className="block xl:inline">कर्मण्येवाधिकारस्ते </span>
                <span className="block xl:inline">मा फलेषु कदाचन ।</span>
              </p>
              <p className="mt-1 xl:mt-0">
                <span className="block xl:inline">मा कर्मफलहेतुर्भूर्मा </span>
                <span className="block xl:inline">ते सङ्गोऽस्त्वकर्मणि ॥</span>
              </p>
            </blockquote>          </figure>
        </div>

        <p className="relative text-xs text-white/50">© {new Date().getFullYear()} {t('app.name')}</p>
      </aside>

      {/* Form */}
      <main className="flex flex-col bg-white">
        <div className="flex items-center justify-between p-4 sm:p-6">
          <div className="flex items-center gap-2 lg:invisible">
            <img src="/logo.png?v=3" alt="" className="h-9 w-9 rounded-full" />
            <span className="text-base font-bold text-brand-800">{t('app.short')}</span>
          </div>
          <LanguageSwitcher />
        </div>

        <div className="flex flex-1 items-center justify-center px-4 pb-12 sm:px-6">
          <form onSubmit={submit} className="fade-in w-full max-w-sm" noValidate>
            <img src="/logo.png?v=3" alt={t('app.name')} className="mb-5 h-20 w-20 rounded-full shadow-md ring-1 ring-slate-200" />
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">{t('auth.title')}</h2>
            <p className="mt-1 text-sm text-slate-500">{t('auth.subtitle')}</p>

            {error && (
              <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className="mt-6 space-y-4">
              <div>
                <label className="label" htmlFor="identifier">{t('auth.identifier')}</label>
                <div className="relative">
                  {isPhone ? (
                    <Smartphone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  ) : (
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  )}
                  <input
                    id="identifier" className="input pl-9" autoFocus autoComplete="username" required
                    placeholder={t('auth.identifierPh')} value={identifier}
                    onChange={(e) => onIdentifierChange(e.target.value)} onPaste={onIdentifierPaste}
                  />
                  {isPhone && identifier && (
                    <span className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs tabular-nums ${isValidPhone(identifier) ? 'text-emerald-600' : 'text-slate-400'}`}>
                      {identifier.length}/{PHONE_LEN}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <label className="label" htmlFor="password">{t('auth.password')}</label>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="password" className="input px-9" type={show ? 'text' : 'password'} autoComplete="current-password" required
                    placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button" onClick={() => setShow((s) => !s)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                    aria-label={show ? t('auth.hide') : t('auth.show')}
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <button type="submit" className="btn btn-primary mt-6 w-full py-2.5" disabled={busy || !identifier || !password}>
              {busy && <Spinner className="h-4 w-4" />}
              {busy ? t('auth.signingIn') : t('auth.signIn')}
            </button>

            <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-slate-400">
              <span className="h-px flex-1 bg-slate-200" /> {t('auth.or')} <span className="h-px flex-1 bg-slate-200" />
            </div>

            <GoogleSignIn onCredential={onGoogle} disabled={busy} />

            {import.meta.env.DEV && <p className="mt-4 text-center text-xs text-slate-400">{t('auth.demo')}</p>}

            {/* the brand panel (with the full verse) is hidden below lg, so phones get it here */}
            <figure lang="sa" className="mt-10 border-t border-orange-100 pt-6 text-center lg:hidden">
              <p className="font-sanskrit text-sm text-brand-600">॥ श्रीमद्भगवद्गीता ॥</p>
              <blockquote className="mt-2 font-sanskrit text-[1.05rem] leading-relaxed text-brand-900">
                <p>कर्मण्येवाधिकारस्ते मा फलेषु कदाचन ।</p>
                <p>मा कर्मफलहेतुर्भूर्मा ते सङ्गोऽस्त्वकर्मणि ॥</p>
              </blockquote>
            </figure>
          </form>
        </div>
      </main>
    </div>
  );
}

