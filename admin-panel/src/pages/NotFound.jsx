import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <p className="text-6xl font-bold text-brand-700">404</p>
      <h1 className="mt-3 text-xl font-semibold text-slate-900">{t('notFound.title')}</h1>
      <p className="mt-1 text-sm text-slate-500">{t('notFound.text')}</p>
      <Link to="/" className="btn btn-primary mt-6">{t('notFound.home')}</Link>
    </div>
  );
}
