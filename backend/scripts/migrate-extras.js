/**
 * Builds the indexes for the feature-expansion modules (test sessions, doubts, calendar, notes, practice, study timer)
 * and the new unique index that stops a test attempt from being stored twice. Adds no data and changes no records.
 * Safe to run again.
 *
 *   node scripts/migrate-extras.js                      (database name must end with _test)
 *   node scripts/migrate-extras.js --allow-production   (take a backup first)
 */
require('dotenv').config();
const mongoose = require('mongoose');
const M = require('../src/models');

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  if (!/_test$/i.test(db.databaseName) && !process.argv.includes('--allow-production')) {
    console.error(`Refusing: "${db.databaseName}" is not a *_test database (back it up, then add --allow-production).`);
    process.exit(1);
  }
  // a unique index cannot be built over duplicates: report them instead of touching anything
  const dups = await db.collection('attempts').aggregate([{ $group: { _id: { t: '$test', s: '$student', n: { $ifNull: ['$attemptNo', 1] } }, c: { $sum: 1 } } }, { $match: { c: { $gt: 1 } } }]).toArray();
  if (dups.length) {
    console.error(`Found ${dups.length} duplicated attempt(s); resolve them first (nothing was changed):`, JSON.stringify(dups.slice(0, 10)));
    process.exit(1);
  }
  for (const name of ['Attempt', 'Question', 'Event', 'TestSession', 'Doubt', 'PersonalEvent', 'StudentNote', 'PracticeAttempt', 'StudySession']) {
    await M[name].createIndexes();
    console.log(`indexes ok: ${name}`);
  }
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
