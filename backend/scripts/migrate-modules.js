/**
 * One-time data migration for the new modules. Safe to run again (every step skips work already done).
 *
 *   node scripts/migrate-modules.js            -> runs against MONGO_URI, ONLY if the database name ends with _test
 *   node scripts/migrate-modules.js --allow-production   -> required for any other database (take a backup first!)
 *
 * Steps
 *  1. Archive orphan fee records and test attempts (student / test no longer exists) into `archivedrecords`
 *     and remove them from the live collections. Nothing is destroyed: the full document is kept in the archive.
 *  2. Copy the old `registrations` (273) and `interviews` into `enquiries`. The originals are left untouched.
 *     Aadhaar numbers are stored encrypted (only the last 4 digits readable).
 *  3. Give every recorded payment a receipt number (per financial year, in payment-date order).
 *  4. Build the indexes of the new collections.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const M = require('../src/models');
const { normalizePhone, isValidPhone } = require('../src/utils/phone');
const { protectAadhaar } = require('../src/utils/secure');

const allowProd = process.argv.includes('--allow-production');

const parseDate = (v) => {
  if (!v) return undefined;
  if (v instanceof Date) return Number.isNaN(v.getTime()) || v.getFullYear() > 2100 || v.getFullYear() < 1900 ? undefined : v;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v));
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${(m[4] || '0').padStart(2, '0')}:${m[5] || '00'}:${m[6] || '00'}+05:30`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getFullYear() > 2100 || d.getFullYear() < 1900 ? undefined : d;
};
const phone = (v) => {
  const p = normalizePhone(String(v || ''));
  return p && isValidPhone(p) ? p : undefined;
};
const yesNo = (v) => (['હા', 'yes', 'Yes', 'हाँ', 'हां', true].includes(v) ? true : ['ના', 'no', 'No', 'नहीं', false].includes(v) ? false : undefined);
const clean = (v) => {
  const s = String(v ?? '').trim();
  return s && s !== '—' && s.toLowerCase() !== 'na' && s !== '-' ? s : undefined;
};
const join = (...parts) => parts.map(clean).filter(Boolean).join(', ') || undefined;
const name = (...parts) => parts.map(clean).filter(Boolean).join(' ').replace(/\s+/g, ' ');

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  if (!/_test$/i.test(db.databaseName) && !allowProd) {
    console.error(`Refusing to migrate "${db.databaseName}": not a *_test database. Back it up, then pass --allow-production.`);
    process.exit(1);
  }
  console.log(`Database: ${db.databaseName}\n`);

  /* 1. archive orphans */
  const studentIds = new Set((await M.User.find({}).distinct('_id')).map(String));
  const testIds = new Set((await M.Test.find({}).distinct('_id')).map(String));
  const archive = async (collectionName, docs, reason) => {
    let n = 0;
    for (const d of docs) {
      await M.ArchivedRecord.updateOne({ collectionName, originalId: d._id }, { $setOnInsert: { reason, doc: d } }, { upsert: true });
      await db.collection(collectionName).deleteOne({ _id: d._id });
      n += 1;
    }
    return n;
  };
  const orphanFees = (await db.collection('fees').find({}).toArray()).filter((f) => !studentIds.has(String(f.student)));
  const orphanAttempts = (await db.collection('attempts').find({}).toArray()).filter((a) => !studentIds.has(String(a.student)) || !testIds.has(String(a.test)));
  console.log(`1. Archived ${await archive('fees', orphanFees, 'Student account no longer exists')} orphan fee record(s)`);
  console.log(`   Archived ${await archive('attempts', orphanAttempts, 'Student or test no longer exists')} orphan attempt(s)`);

  /* 2. registrations + interviews -> enquiries */
  await M.Enquiry.syncIndexes();
  const enq = M.Enquiry.collection;
  let added = 0;
  let skipped = 0;
  const upsert = async (legacyCol, r, doc) => {
    const res = await enq.updateOne({ 'legacy.collection': legacyCol, 'legacy.id': r._id }, { $setOnInsert: doc }, { upsert: true });
    if (res.upsertedCount) added += 1;
    else skipped += 1;
  };
  for (const r of await db.collection('registrations').find({}).toArray()) {
    const a = protectAadhaar(r.aadhaar_number);
    const created = parseDate(r.createdAt) || r._id.getTimestamp();
    const deleted = r.deletedAt ? parseDate(r.deletedAt) || new Date() : null;
    await upsert('registrations', r, {
      firstName: clean(r.first_name), middleName: clean(r.middle_name), lastName: clean(r.last_name),
      fullName: name(r.first_name, r.middle_name, r.last_name) || 'Unknown',
      gender: clean(r.gender), birthDate: parseDate(r.birth_date),
      mobile: phone(r.mobile), whatsapp: phone(r.whatsapp_mobile), email: clean(r.email)?.toLowerCase(),
      permanentAddress: clean(r.permanent_address), currentAddress: clean(r.current_address),
      education: join(r.graduation_degree, r.graduation_university, r.graduation_year, r.last_semester_score != null && `score ${r.last_semester_score}`, r.other_qualification),
      examTarget: clean(r.exam_target),
      previousCoaching: yesNo(r.coaching_taken) ? clean(r.coaching_details) || 'Yes' : undefined,
      facilities: { library: yesNo(r.library_facility), meal: yesNo(r.meal_facility), hostel: yesNo(r.hostel_facility) },
      guardianOccupation: clean(r.guardian_occupation), guardianMobile: phone(r.guardian_mobile),
      aadhaarLast4: a.last4, aadhaarEnc: a.enc,
      source: 'registration', status: deleted ? 'closed' : 'new',
      remarks: deleted ? 'Marked deleted in the old registration system' : undefined,
      followUps: [{ at: created, note: 'Registration form submitted (imported)', status: 'new' }, ...(deleted ? [{ at: deleted, note: 'Deleted in the old system', status: 'closed' }] : [])],
      legacy: { collection: 'registrations', id: r._id },
      extra: {
        branch: clean(r.branch), age: r.age, competitiveExamTaken: clean(r.competitive_exam_taken), competitiveExamDetails: clean(r.competitive_exam_details),
        femaleHostelAgree: clean(r.female_hostel_agree), termsAgree: clean(r.terms_agree),
      },
      createdAt: created, updatedAt: new Date(),
    });
  }
  for (const r of await db.collection('interviews').find({}).toArray()) {
    await upsert('interviews', r, {
      firstName: clean(r.first_name), middleName: clean(r.middle_name), lastName: clean(r.last_name),
      fullName: name(r.first_name, r.middle_name, r.last_name) || 'Unknown',
      gender: clean(r.gender), birthDate: parseDate(r.birth_date),
      mobile: phone(r.mobile), whatsapp: phone(r.whatsapp_mobile), city: clean(r.district),
      permanentAddress: clean(r.permanent_address), currentAddress: clean(r.current_address),
      education: join(r.graduation, r.post_graduation), examTarget: join(r.exam_type, r.exam_type_other),
      source: 'interview', status: r.deletedAt ? 'closed' : 'new',
      followUps: [{ at: r.createdAt || r._id.getTimestamp(), note: 'Interview guidance form submitted (imported)', status: 'new' }],
      legacy: { collection: 'interviews', id: r._id },
      extra: { branch: clean(r.branch), age: r.age, advtNo: clean(r.advt_no), interviewDate: r.interview_date ? String(r.interview_date) : undefined },
      createdAt: r.createdAt || r._id.getTimestamp(), updatedAt: new Date(),
    });
  }
  console.log(`2. Enquiries: ${added} imported, ${skipped} already there (total ${await M.Enquiry.countDocuments()})`);

  /* 3. receipt numbers for existing payments, oldest first */
  const fees = await db.collection('fees').find({ 'payments.0': { $exists: true } }).toArray();
  const todo = fees.flatMap((f) => f.payments.filter((p) => !p.receiptNo).map((p) => ({ fee: f._id, p }))).sort((x, y) => new Date(x.p.date) - new Date(y.p.date));
  for (const { fee, p } of todo) {
    const d = new Date(p.date || Date.now());
    const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    const label = `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;
    const c = await mongoose.model('Counter').findByIdAndUpdate(`receipt-${label}`, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
    await db.collection('fees').updateOne({ _id: fee, 'payments._id': p._id }, { $set: { 'payments.$.receiptNo': `RBSD/${label}/${String(c.seq).padStart(6, '0')}` } });
  }
  console.log(`3. Receipt numbers given to ${todo.length} payment(s)`);

  /* 4. indexes */
  for (const m of ['Attendance', 'Assignment', 'AssignmentSubmission', 'Notification', 'ArchivedRecord', 'Fee']) await M[m].syncIndexes();
  console.log('4. Indexes ready');

  await mongoose.disconnect();
  console.log('\nMigration finished.');
})().catch((e) => {
  console.error('Migration failed:', e);
  process.exit(1);
});
