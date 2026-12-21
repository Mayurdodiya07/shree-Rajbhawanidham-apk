/**
 * Razorpay webhook. The gateway tells us about every captured/failed payment even if the student's phone
 * dropped offline right after paying. Must receive the RAW body (signature is computed over it).
 */
const rzp = require('../services/razorpay');
const M = require('../models');

module.exports = async (req, res) => {
  const raw = req.body; // Buffer (express.raw)
  if (!Buffer.isBuffer(raw) || !rzp.verifyWebhookSignature(raw, req.get('x-razorpay-signature'))) {
    return res.status(400).json({ success: false, message: 'Invalid signature' });
  }
  try {
    const event = JSON.parse(raw.toString('utf8'));
    const payment = event.payload?.payment?.entity;
    if (payment && ['payment.captured', 'payment.failed', 'order.paid'].includes(event.event)) {
      await rzp.settle(payment);
    }
    if (event.event === 'refund.processed') {
      const paymentId = event.payload?.refund?.entity?.payment_id;
      if (paymentId) await M.GatewayPayment.updateOne({ paymentId }, { status: 'refunded' });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Razorpay webhook error:', err.message);
    res.status(500).json({ success: false }); // Razorpay will retry
  }
};
