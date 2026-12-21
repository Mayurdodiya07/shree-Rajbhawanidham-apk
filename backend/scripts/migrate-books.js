/**
 * Builds the indexes for Books & Material Management (items, stock ledger, purchases, issues, holdings, request ids)
 * and the digital material access log. Adds no data and changes no records. Safe to run again.
 *
 *   node scripts/migrate-books.js                      (database name must end with _test)
 *   node scripts/migrate-books.js --allow-production   (take a backup first)
 */
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const M = require('../src/models');

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  if (!/_test$/i.test(db.databaseName) && !process.argv.includes('--allow-production')) {
    console.error(`Refusing: "${db.databaseName}" is not a *_test database (back it up, then add --allow-production).`);
    process.exit(1);
  }
  for (const name of ['BookItem', 'BookTxn', 'BookPurchase', 'BookIssue', 'BookHolding', 'BookRequest', 'MaterialAccess']) {
    await M[name].createIndexes();
    console.log(`indexes ok: ${name}`);
  }
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
