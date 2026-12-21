/**
 * Field-level encryption for very sensitive values (Aadhaar numbers of enquiries).
 * AES-256-GCM; the key comes from DATA_ENCRYPTION_KEY (or is derived from JWT_SECRET when that is not set).
 * Changing the key makes previously stored values unreadable, so set DATA_ENCRYPTION_KEY once and keep it.
 */
const crypto = require('crypto');

const key = () =>
  crypto.createHash('sha256').update(process.env.DATA_ENCRYPTION_KEY || `rbsd-data:${process.env.JWT_SECRET || ''}`).digest();

const encrypt = (plain) => {
  if (!plain) return undefined;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
};

const decrypt = (stored) => {
  if (!stored) return null;
  try {
    const [v, iv, tag, data] = String(stored).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null; // wrong key or damaged value
  }
};

/** "123412341234" -> { last4: "1234", enc: "v1:..." }; anything that is not 12 digits is ignored */
const protectAadhaar = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length !== 12) return {};
  return { last4: digits.slice(-4), enc: encrypt(digits) };
};

const maskAadhaar = (last4) => (last4 ? `XXXX-XXXX-${last4}` : '');

module.exports = { encrypt, decrypt, protectAadhaar, maskAadhaar };
