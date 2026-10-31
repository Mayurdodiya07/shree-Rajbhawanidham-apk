/**
 * Indian mobile numbers are stored as exactly 10 digits.
 * Accepts pasted values such as "+91 98765 43210", "098765-43210", "(98765) 43210".
 */
const normalizePhone = (value) => {
  if (value === undefined || value === null) return value;
  let d = String(value).replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
};

const isValidPhone = (v) => !v || /^\d{10}$/.test(v);

/** True when the text only contains characters a phone number may have (no letters / @) */
const looksLikePhone = (v) => /^[\d\s+\-().]+$/.test(String(v || '').trim());

module.exports = { normalizePhone, isValidPhone, looksLikePhone };
