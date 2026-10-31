import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Avatar, Card, EnumBadge, PageHeader, Spinner } from '../components/ui';
import { Select } from '../components/form/FormFields';
import PhoneInput from '../components/form/PhoneInput';
import { isValidPhone, normalizePhone } from '../utils/phone';

export default function Profile() {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const [form, setForm] = useState({ name: user.name || '', phone: normalizePhone(user.phone || ''), email: user.email || '', language: user.language || 'en' });
  const [pwd, setPwd] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);

  const saveProfile = async (e) => {
    e.preventDefault();
    if (form.phone && !isValidPhone(form.phone)) return toast.error(t('common.phoneInvalid'));
    setSaving(true);
    try {
      const res = await api.put('/auth/profile', form);
      setUser(res.data.data);
      toast.success(t('profile.updated'));
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    if (pwd.newPassword !== pwd.confirm) return toast.error(t('profile.mismatch'));
    setChanging(true);
    try {
      await api.put('/auth/password', { currentPassword: pwd.currentPassword, newPassword: pwd.newPassword });
      toast.success(t('profile.changed'));
      setPwd({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setChanging(false);
    }
  };

  const bind = (obj, setObj, k) => ({ value: obj[k], onChange: (e) => setObj((o) => ({ ...o, [k]: e.target.value })) });

  return (
    <div className="fade-in">
      <PageHeader title={t('nav.profile')} subtitle={t('sub.profile')} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('profile.personal')}>
          <div className="mb-5 flex items-center gap-4">
            <Avatar name={user.name} size="h-14 w-14 text-base" />
            <div>
              <p className="font-semibold text-slate-900">{user.name}</p>
              <EnumBadge group="role" value={user.role} />
            </div>
          </div>
          <form onSubmit={saveProfile} className="space-y-4">
            <div>
              <label className="label">{t('f.name')}</label>
              <input className="input" required {...bind(form, setForm, 'name')} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">{t('f.email')}</label>
                <input className="input" type="email" {...bind(form, setForm, 'email')} />
              </div>
              <div>
                <label className="label">{t('f.phone')}</label>
                <PhoneInput value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} />
              </div>
            </div>
            <div>
              <label className="label">{t('f.language')}</label>
              <Select value={form.language} onChange={(v) => setForm((f) => ({ ...f, language: v }))} placeholder={null} options={['en', 'gu', 'hi'].map((l) => ({ value: l, label: t(`enums.language.${l}`) }))} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />} {t('common.save')}
            </button>
          </form>
        </Card>

        <Card title={t('profile.security')}>
          <form onSubmit={changePassword} className="space-y-4">
            <div>
              <label className="label">{t('profile.current')}</label>
              <input className="input" type="password" required autoComplete="current-password" {...bind(pwd, setPwd, 'currentPassword')} />
            </div>
            <div>
              <label className="label">{t('profile.newPwd')}</label>
              <input className="input" type="password" required minLength={6} autoComplete="new-password" {...bind(pwd, setPwd, 'newPassword')} />
            </div>
            <div>
              <label className="label">{t('profile.confirm')}</label>
              <input className="input" type="password" required minLength={6} autoComplete="new-password" {...bind(pwd, setPwd, 'confirm')} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={changing}>
              {changing && <Spinner className="h-4 w-4" />} {t('profile.change')}
            </button>
          </form>
        </Card>
      </div>
    </div>
  );
}
