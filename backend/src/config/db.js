const mongoose = require('mongoose');

/**
 * Connects to MongoDB. Guard rails so testing and production never mix:
 *  - production (NODE_ENV=production) refuses a database whose name ends with _test
 *  - any other environment warns loudly when it is NOT on a *_test database
 */
const connectDB = async () => {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/rajbhawanidham_test';
  await mongoose.connect(uri);
  const name = mongoose.connection.name;
  const isTest = /_test$/i.test(name);
  if (process.env.NODE_ENV === 'production' && isTest) {
    await mongoose.disconnect();
    throw new Error(`Production must not use the test database "${name}". Check MONGO_URI.`);
  }
  if (process.env.NODE_ENV !== 'production' && !isTest) {
    console.warn(`WARNING: ${process.env.NODE_ENV || 'development'} server is using database "${name}" (not a *_test database).`);
  }
  console.log(`MongoDB connected: ${mongoose.connection.host}/${name}`);
};

module.exports = connectDB;
