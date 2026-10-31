import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import Modal from './ui/Modal';
import { fmtDate } from '../utils/format';

/** Login details for a student (after approving an admission or resetting a password). The password is shown only now. */
const waLink = (phone, text) => `https://wa.me/91${String(phone || '').replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(text)}`;

export default function CredentialsModal({ info, onClose }) {
  const { t } = useTranslation();
  if (!info) return null;
  const msg = t('adm.shareMsg', { name: info.name, id: info.loginId, pwd: info.password, roll: info.rollNo, till: fmtDate(info.subscriptionEnd) });
  const copy = () => navigator.clipboard?.writeText(msg).then(() => toast.success(t('common.copy')));
  return (
    <Modal open onClose={onClose} size="sm" title={t('adm.created')} subtitle={t('adm.createdSub')}>
      <div className="space-y-2 rounded-xl bg-emerald-50 p-4 text-sm">
        <p><span className="text-slate-500">{t('adm.loginId')}:</span> <b>{info.loginId}</b></p>
        <p><span className="text-slate-500">{t('f.password')}:</span> <b className="font-mono">{info.password}</b></p>
        <p><span className="text-slate-500">{t('f.rollNo')}:</span> <b>{info.rollNo}</b></p>
        <p><span className="text-slate-500">{t('adm.validTill')}:</span> <b>{fmtDate(info.subscriptionEnd)}</b></p>
      </div>
      <p className="mt-3 text-xs text-amber-700">{t('adm.pwdOnce')}</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-outline" onClick={copy}>{t('common.copy')}</button>
        <a className="btn btn-primary" href={waLink(info.loginId, msg)} target="_blank" rel="noreferrer">WhatsApp</a>
      </div>
    </Modal>
  );
}
