const M = require('../models');
const { ApiError } = require('./helpers');

/**
 * Adds one payment to a fee record atomically.
 * The balance check and the update happen in ONE database operation, so two approvals / payments arriving at the
 * same moment can never push the fee past its due amount (or credit the same money twice).
 * allowOver: money that has really been received (a captured Razorpay payment) is always recorded, even above the
 * balance, so nothing is lost; the caller logs it for the office to refund / adjust.
 */
const creditFee = async (feeId, payment, { allowOver = false } = {}) => {
  const amount = Number(payment.amount);
  if (!amount || amount < 1) throw new ApiError(400, 'Enter a valid amount');
  const fee = await M.Fee.findOneAndUpdate(
    { _id: feeId, ...(allowOver ? {} : { dueAmount: { $gte: amount } }) },
    { $push: { payments: { ...payment, amount } }, $inc: { paidAmount: amount, dueAmount: -amount } },
    { returnDocument: 'after' }
  );
  if (!fee) {
    const current = await M.Fee.findById(feeId).select('dueAmount');
    if (!current) throw new ApiError(404, 'Fee record not found');
    throw new ApiError(400, `Amount exceeds the due balance (${current.dueAmount})`);
  }
  await fee.save(); // the model recomputes paid / due / status from the payments list (and numbers the receipt)
  const added = fee.payments[fee.payments.length - 1];
  require('../services/autoNotify').fee(fee.student, amount, added?.receiptNo);
  return fee;
};

/** Aggregation stages that drop fee records whose student account no longer exists (deleted before delete was guarded) */
const liveStudentStages = [
  { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: '_st', pipeline: [{ $project: { _id: 1 } }] } },
  { $match: { '_st.0': { $exists: true } } },
  { $project: { _st: 0 } },
];

/** Ids of existing students, for find() filters: { student: { $in: ids } } */
const liveStudentIds = () => M.User.find({ role: 'student' }).distinct('_id');

module.exports = { creditFee, liveStudentStages, liveStudentIds };
