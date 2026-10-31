import { useTranslation } from 'react-i18next';
import { cx } from '../../utils/format';
import { PHONE_LEN, isValidPhone, normalizePhone, typedPhone } from '../../utils/phone';

/**
 * 10-digit mobile input. Letters/spaces are ignored while typing and pasted values such as
 * "+91 98765 43210" are cleaned automatically.
 */
export default function PhoneInput({ value = '', onChange, disabled, id, placeholder = '98765 43210', autoFocus, invalid }) {
  const { t } = useTranslation();
  const len = String(value).length;
  const bad = invalid || (len > 0 && !isValidPhone(value));

  const onPaste = (e) => {
    e.preventDefault();
    const pasted = normalizePhone(e.clipboardData.getData('text')).slice(0, PHONE_LEN);
    onChange(pasted);
  };

  return (
    <div>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500">+91</span>
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          autoFocus={autoFocus}
          maxLength={PHONE_LEN}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(typedPhone(e.target.value))}
          onPaste={onPaste}
          aria-invalid={bad || undefined}
          className={cx('input pl-11 pr-14 tabular-nums tracking-wide', bad && 'border-red-300 focus:border-red-400 focus:ring-red-100')}
        />
        <span className={cx('pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs tabular-nums', len === PHONE_LEN ? 'text-emerald-600' : bad ? 'text-red-500' : 'text-slate-400')}>
          {len}/{PHONE_LEN}
        </span>
      </div>
      {bad && len > 0 && <p className="mt-1 text-xs text-red-600">{t('common.phoneInvalid')}</p>}
    </div>
  );
}
