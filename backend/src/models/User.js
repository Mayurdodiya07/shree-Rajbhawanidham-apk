const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { normalizePhone, isValidPhone } = require('../utils/phone');

const { Schema } = mongoose;

const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } });
const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);

const userSchema = new Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true },
    email: { type: String, lowercase: true, trim: true, unique: true, sparse: true },
    phone: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
      set: normalizePhone,
      validate: { validator: isValidPhone, message: 'Enter a valid 10-digit mobile number' },
    },
    password: { type: String, required: [true, 'Password is required'], minlength: [6, 'Password must be at least 6 characters'], select: false },
    role: { type: String, enum: ['admin', 'teacher', 'student'], default: 'student', index: true },
    status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
    rollNo: { type: String, unique: true, sparse: true },
    batch: { type: Schema.Types.ObjectId, ref: 'Batch', index: true },
    language: { type: String, enum: ['en', 'gu', 'hi'], default: 'gu' },
    gender: { type: String, enum: ['male', 'female', 'other', ''], default: '' },
    dob: Date,
    college: { type: String, trim: true },
    course: { type: String, trim: true },
    city: { type: String, trim: true },
    address: { type: String, trim: true },
    guardianName: { type: String, trim: true },
    guardianPhone: {
      type: String,
      trim: true,
      set: normalizePhone,
      validate: { validator: isValidPhone, message: 'Enter a valid 10-digit guardian mobile number' },
    },
    caste: { type: String, trim: true },
    education: { type: String, trim: true },
    nativePlace: { type: String, trim: true },
    parentJob: { type: String, trim: true },
    guardianPhone2: { type: String, trim: true },
    // students only: access to the app runs from start to end (3 years from admission)
    subscriptionStart: Date,
    subscriptionEnd: Date,
    avatar: String,
    fcmToken: String,
    // push notification devices of this student (Firebase Cloud Messaging tokens)
    devices: [{ token: { type: String, required: true }, platform: String, lang: String, updatedAt: { type: Date, default: Date.now } }],
    // push categories this student switched off in the app (the in-app inbox still lists them)
    mutedNotifications: { type: [String], default: undefined },
    dailyStudyTargetMinutes: { type: Number, min: 0, max: 1440 },
    lastLoginAt: Date,
    noticesSeenAt: Date,
    // AI tutor: pilot switch and optional personal limits (empty = use the global limits)
    aiEnabled: { type: Boolean, default: false },
    aiDailyLimit: { type: Number, min: 0 },
    aiMonthlyLimit: { type: Number, min: 0 },
    // staff only: a teacher with this switch may run Books & Material (admins always can)
    canManageBooks: { type: Boolean, default: false },
  },
  { timestamps: true }
);

userSchema.pre('validate', function validateContact() {
  if (!this.email && !this.phone) {
    this.invalidate('phone', 'Either phone or email is required');
  }
});

userSchema.pre('save', async function preSave() {
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 10);
  }
  if (this.role === 'student' && !this.rollNo) {
    const year = new Date().getFullYear().toString().slice(-2);
    const c = await Counter.findByIdAndUpdate(`roll-${year}`, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
    this.rollNo = `RBSD-${year}-${String(c.seq).padStart(4, '0')}`;
  }
});

userSchema.methods.subscriptionExpired = function subscriptionExpired() {
  return this.role === 'student' && !!this.subscriptionEnd && this.subscriptionEnd < new Date();
};

userSchema.methods.comparePassword = function comparePassword(plain) {
  return bcrypt.compare(plain, this.password);
};

userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
