/**
 * Removes the records created by scripts/verify-modules.js (everything tagged "e2e<digits>") from a *_test database,
 * so test data never shows up in the student app or admin panel.
 *   node scripts/cleanup-e2e.js            (MONGO_URI must point at a *_test database)
 * Also called automatically at the end of verify-modules.js.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const TAG = /^e2e\d+/;

const cleanup = async (db) => {
  if (!/_test$/i.test(db.databaseName)) throw new Error(`Refusing: "${db.databaseName}" is not a *_test database.`);
  const out = {};
  const del = async (col, filter) => {
    const r = await db.collection(col).deleteMany(filter);
    if (r.deletedCount) out[col] = (out[col] || 0) + r.deletedCount;
  };
  const users = await db.collection('users').find({ $or: [{ name: TAG }, { email: /@t2\.test$/ }] }).project({ _id: 1 }).toArray();
  const uids = users.map((u) => u._id);
  // admissions / enquiries converted into accounts by the tests
  const adm = await db.collection('admissions').find({ fullName: TAG }).project({ student: 1 }).toArray();
  const enq = await db.collection('enquiries').find({ fullName: TAG }).project({ student: 1 }).toArray();
  [...adm, ...enq].forEach((x) => x.student && uids.push(x.student));
  const tests = (await db.collection('tests').find({ $or: [{ 'title.en': TAG }] }).project({ _id: 1 }).toArray()).map((t) => t._id);
  const asg = (await db.collection('assignments').find({ title: TAG }).project({ _id: 1 }).toArray()).map((a) => a._id);
  const notices = (await db.collection('notices').find({ 'title.en': TAG }).project({ _id: 1 }).toArray()).map((n) => String(n._id));

  await del('attempts', { $or: [{ student: { $in: uids } }, { test: { $in: tests } }] });
  await del('tests', { _id: { $in: tests } });
  await del('assignmentsubmissions', { $or: [{ student: { $in: uids } }, { assignment: { $in: asg } }] });
  await del('assignments', { _id: { $in: asg } });
  await del('fees', { student: { $in: uids } });
  await del('paymentrequests', { $or: [{ student: { $in: uids } }, { reference: /^PR-e2e/ }] });
  await del('gatewaypayments', { student: { $in: uids } });
  await del('notifications', { $or: [{ 'title.en': TAG }, { 'data.id': { $in: [...tests, ...asg].map(String).concat(notices) } }, { 'target.students': { $in: uids } }] });
  await del('notices', { 'title.en': TAG });
  await del('subjects', { 'name.en': TAG });
  await del('admissions', { fullName: TAG });
  await del('enquiries', { fullName: TAG });
  await del('bookmarks', { student: { $in: uids } });
  await del('lectureprogresses', { student: { $in: uids } });
  for (const col of ['doubts', 'personalevents', 'studentnotes', 'practiceattempts', 'studysessions', 'testsessions', 'studylogs', 'studentmilestones']) await del(col, { student: { $in: uids } });
  await del('testsessions', { test: { $in: tests } });
  await del('events', { 'title.en': TAG });
  await del('questions', { 'question.en': TAG });
  await del('auditlogs', { $or: [{ summary: TAG }, { summary: /e2e\d+/ }] });
  // attendance: drop the test students' marks (sheets that only contained them disappear)
  if (uids.length) {
    await db.collection('attendances').updateMany({}, { $pull: { records: { student: { $in: uids } }, corrections: { student: { $in: uids } } } });
    await del('attendances', { records: { $size: 0 } });
  }
  // Books & Material (test items are titled e2e...; request ids start with the tag)
  const bookItems = (await db.collection('bookitems').find({ title: TAG }).project({ _id: 1 }).toArray()).map((b) => b._id);
  const bookOr = [{ item: { $in: bookItems } }, { student: { $in: uids } }];
  for (const col of ['booktxns', 'bookissues', 'bookholdings']) await del(col, { $or: bookOr });
  await del('bookpurchases', { $or: [{ supplier: TAG }, { 'lines.item': { $in: bookItems } }] });
  await del('bookrequests', { _id: /^[a-z]+:e2e\d+/ });
  await del('bookitems', { _id: { $in: bookItems } });
  await del('materialaccesses', { student: { $in: uids } });
  await del('users', { _id: { $in: uids } });
  return out;
};

if (require.main === module) {
  (async () => {
    await mongoose.connect(process.env.MONGO_URI);
    const out = await cleanup(mongoose.connection.db);
    console.log('Removed:', Object.keys(out).length ? JSON.stringify(out) : 'nothing');
    await mongoose.disconnect();
  })().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}

module.exports = { cleanup };
