/** Mobile numbers are always exactly 10 digits (India). */
export const PHONE_LEN = 10;

export const digitsOnly = (v) => String(v ?? '').replace(/\D/g, '');

/** Clean a pasted value: "+91 98765 43210", "098765-43210", "(98765) 43210" -> "9876543210" */
export const normalizePhone = (v) => {
  let d = digitsOnly(v);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
};

/** While typing: digits only, never more than 10 */
export const typedPhone = (v) => digitsOnly(v).slice(0, PHONE_LEN);

export const isValidPhone = (v) => /^\d{10}$/.test(String(v ?? ''));

/** 9876543210 -> "98765 43210" (display only) */
export const fmtPhone = (v) => {
  const d = digitsOnly(v);
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : v || '—';
};

/** True when the text has no letters or "@", i.e. it is meant to be a phone number */
export const looksLikePhone = (v) => /^[\d\s+\-().]+$/.test(String(v || '').trim());
