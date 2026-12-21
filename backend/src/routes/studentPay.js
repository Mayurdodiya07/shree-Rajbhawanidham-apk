/** Student app: pay fees online through Razorpay (UPI, cards, netbanking, EMI). Mounted under /student. */
const router = require('express').Router();
const M = require('../models');
const rzp = require('../services/razorpay');
const { ApiError, asyncHandler } = require('../utils/helpers');

router.get('/pay/config', (req, res) => {
  res.json({ success: true, data: { enabled: rzp.enabled(), keyId: rzp.enabled() ? rzp.keyId() : null } });
});

/** Create a Razorpay order for (part of) a fee's due balance */
router.post(
  '/pay/order',
  asyncHandler(async (req, res) => {
    const fee = req.body.feeId
      ? await M.Fee.findOne({ _id: req.body.feeId, student: req.user._id })
      : await M.Fee.findOne({ student: req.user._id, dueAmount: { $gt: 0 } }).sort('-createdAt');
    if (!fee) throw new ApiError(404, 'No fee record found');
    if (fee.dueAmount <= 0) throw new ApiError(400, 'Nothing is due on this fee');
    const amount = req.body.amount === undefined ? fee.dueAmount : Number(req.body.amount);
    if (!Number.isInteger(amount) || amount < 1) throw new ApiError(400, 'Enter a valid amount');
    if (amount > fee.dueAmount) throw new ApiError(400, `Amount exceeds the due balance (${fee.dueAmount})`);

    // Double-payment guard. Orders opened in the last 30 minutes that are not paid yet could still be paid:
    //  - same amount -> hand back that order (Razorpay accepts only one successful payment per order)
    //  - otherwise the new order must fit in what is left after those open orders
    const since = new Date(Date.now() - 30 * 60 * 1000);
    const open = await M.GatewayPayment.find({ fee: fee._id, student: req.user._id, status: 'created', settled: false, createdAt: { $gte: since } }).sort('-createdAt');
    let reserved = 0;
    for (const o of open) {
      const live = await rzp.fetchOrder(o.orderId).catch(() => null);
      if (!live || live.status === 'paid') continue; // paid ones are credited by verify / webhook (balance updates then)
      if (o.amount === amount) {
        return res.status(201).json({
          success: true,
          data: {
            orderId: o.orderId,
            amount: live.amount,
            currency: live.currency,
            keyId: rzp.keyId(),
            name: 'Shri Rajbhavani Saraswati Dham',
            description: 'Course fee',
            prefill: { name: req.user.name, email: req.user.email, contact: req.user.phone },
          },
        });
      }
      reserved += o.amount;
    }
    if (reserved && amount > fee.dueAmount - reserved) {
      throw new ApiError(409, `A payment of ${reserved} for this fee is already in progress. Please wait a few minutes, or pay ${Math.max(fee.dueAmount - reserved, 0)} or less.`);
    }

    const order = await rzp.createOrder({
      amount,
      receipt: `fee_${fee._id}_${Date.now()}`.slice(0, 40),
      notes: { student: String(req.user._id), fee: String(fee._id) },
    });
    await M.GatewayPayment.create({ student: req.user._id, fee: fee._id, amount, orderId: order.id });
    res.status(201).json({
      success: true,
      data: {
        orderId: order.id,
        amount: order.amount, // paise, as Razorpay expects
        currency: order.currency,
        keyId: rzp.keyId(),
        name: 'Shri Rajbhavani Saraswati Dham',
        description: 'Course fee',
        prefill: { name: req.user.name, email: req.user.email, contact: req.user.phone },
      },
    });
  })
);

/** The app calls this right after checkout succeeds; we re-check with Razorpay, never trusting the app alone */
router.post(
  '/pay/verify',
  asyncHandler(async (req, res) => {
    const { orderId, paymentId, signature } = req.body;
    if (!orderId || !paymentId || !signature) throw new ApiError(400, 'Missing payment details');
    const gp = await M.GatewayPayment.findOne({ orderId, student: req.user._id });
    if (!gp) throw new ApiError(404, 'Payment not found');
    if (!rzp.verifyCheckoutSignature(orderId, paymentId, signature)) throw new ApiError(400, 'Payment verification failed');
    const entity = await rzp.fetchPayment(paymentId);
    if (entity.order_id !== orderId) throw new ApiError(400, 'Payment does not belong to this order');
    const done = await rzp.settle(entity);
    res.json({ success: true, message: done?.status === 'paid' ? 'Payment successful' : 'Payment is being confirmed', data: { status: done?.status || gp.status } });
  })
);

router.get(
  '/pay/history',
  asyncHandler(async (req, res) => {
    const data = await M.GatewayPayment.find({ student: req.user._id, status: { $ne: 'created' } }).sort('-createdAt').limit(50);
    res.json({ success: true, data });
  })
);

module.exports = router;
