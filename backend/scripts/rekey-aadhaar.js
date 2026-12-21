/**
 * Re-encrypts the stored Aadhaar numbers of enquiries after DATA_ENCRYPTION_KEY was set or changed.
 * The old key must be given; the new key is the one currently in .env.
 *
 *   node scripts/rekey-aadhaar.js --old-from-jwt            old values were encrypted before DATA_ENCRYPTION_KEY existed
 *   OLD_DATA_ENCRYPTION_KEY=<old> node scripts/rekey-aadhaar.js      old values used an earlier DATA_ENCRYPTION_KEY
 *   add --allow-production for a database whose name does not end with _test (take a backup first)
 *
 * Values that already decrypt with the current key are left alone, so it is safe to run twice.
 */
require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../src/utils/secure');

const oldKeyMaterial = process.argv.includes('--old-from-jwt')
  ? `rbsd-data:${process.env.JWT_SECRET || ''}`
  : process.env.OLD_DATA_ENCRYPTION_KEY;
if (!oldKeyMaterial) {
  console.error('Give the old key: --old-from-jwt or OLD_DATA_ENCRYPTION_KEY=...');
  process.exit(1);
}
const oldKey = crypto.createHash('sha256').update(oldKeyMaterial).digest();
const decryptOld = (stored) => {
  try {
    const [v, iv, tag, data] = String(stored).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', oldKey, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
};

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  if (!/_test$/i.test(db.databaseName) && !process.argv.includes('--allow-production')) {
    console.error(`Refusing: "${db.databaseName}" is not a *_test database (back it up, then add --allow-production).`);
    process.exit(1);
  }
  const col = db.collection('enquiries');
  let rekeyed = 0;
  let current = 0;
  let unreadable = 0;
  for await (const e of col.find({ aadhaarEnc: { $exists: true, $ne: null } }, { projection: { aadhaarEnc: 1 } })) {
    if (decrypt(e.aadhaarEnc)) {
      current += 1;
      continue;
    }
    const plain = decryptOld(e.aadhaarEnc);
    if (!plain) {
      unreadable += 1;
      continue;
    }
    await col.updateOne({ _id: e._id }, { $set: { aadhaarEnc: encrypt(plain) } });
    rekeyed += 1;
  }
  console.log(`Database ${db.databaseName}: re-encrypted ${rekeyed}, already on the current key ${current}, unreadable with both keys ${unreadable}`);
  await mongoose.disconnect();
  process.exit(unreadable ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
