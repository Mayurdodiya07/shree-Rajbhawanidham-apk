import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { Spinner } from '../components/ui';
import { toDateInput } from '../utils/format';

const EMPTY = { examName: '', examDate: '', supportPhone: '', supportWhatsapp: '', supportEmail: '', supportHours: '', privacy: '', terms: '', quotes: '' };

function Section({ title, hint, children }) {
  return (
    <section className="card p-5">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {hint && <p className="mb-3 mt-0.5 text-xs text-slate-500">{hint}</p>}
      <div className="mt-3 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export default function AppSettingsPage() {
  const { t } = useTranslation();
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/settings/app')
      .then((r) => {
        const v = r.data.data || {};
        setForm({ ...EMPTY, ...v, examDate: v.examDate ? toDateInput(v.examDate) : '', quotes: (v.quotes || []).join('\n') });
      })
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/settings/app', { ...form, examDate: form.examDate || null });
      toast.success(t('set.saved'));
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>;

  return (
    <form onSubmit={save} className="fade-in space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{t('nav.settings')}</h1>
        <p className="text-sm text-slate-500">{t('sub.settings')}</p>
      </div>

      <Section title={t('set.exam')} hint={t('set.examHint')}>
        <div>
          <label className="label">{t('set.examName')}</label>
          <input className="input" value={form.examName} onChange={set('examName')} placeholder="GPSC Class 1–2 Preliminary" />
        </div>
        <div>
          <label className="label">{t('set.examDate')}</label>
          <input className="input" type="date" value={form.examDate} onChange={set('examDate')} />
        </div>
      </Section>

      <Section title={t('set.support')} hint={t('set.supportHint')}>
        <div>
          <label className="label">{t('set.phone')}</label>
          <input className="input" value={form.supportPhone} onChange={set('supportPhone')} />
        </div>
        <div>
          <label className="label">WhatsApp</label>
          <input className="input" value={form.supportWhatsapp} onChange={set('supportWhatsapp')} />
        </div>
        <div>
          <label className="label">{t('f.email')}</label>
          <input className="input" type="email" value={form.supportEmail} onChange={set('supportEmail')} />
        </div>
        <div>
          <label className="label">{t('set.hours')}</label>
          <input className="input" value={form.supportHours} onChange={set('supportHours')} placeholder="Mon–Sat, 10 AM – 6 PM" />
        </div>
      </Section>

      <Section title={t('set.quotes')} hint={t('set.quotesHint')}>
        <div className="sm:col-span-2">
          <textarea className="input" rows={5} value={form.quotes} onChange={set('quotes')} />
        </div>
      </Section>

      <Section title={t('set.policies')} hint={t('set.policiesHint')}>
        <div className="sm:col-span-2">
          <label className="label">{t('set.privacy')}</label>
          <textarea className="input" rows={8} value={form.privacy} onChange={set('privacy')} />
        </div>
        <div className="sm:col-span-2">
          <label className="label">{t('set.terms')}</label>
          <textarea className="input" rows={8} value={form.terms} onChange={set('terms')} />
        </div>
      </Section>

      <div className="flex justify-end">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving && <Spinner className="h-4 w-4" />} {t('common.save')}
        </button>
      </div>
    </form>
  );
}
