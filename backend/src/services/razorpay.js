/**
 * Razorpay (Standard Checkout) - thin REST client. No SDK: just Basic auth over HTTPS.
 * The secret never leaves the server; the app only receives the public key id and an order id.
 */
const crypto = require('crypto');
const M = require('../models');
const { ApiError } = require('../utils/helpers');
const { creditFee } = require('../utils/fees');

const keyId = () => process.env.RAZORPAY_KEY_ID || '';
const keySecret = () => process.env.RAZORPAY_KEY_SECRET || '';
const enabled = () => !!(keyId() && keySecret());

const call = async (method, path, body) => {
  if (!enabled()) throw new ApiError(503, 'Online payment is not configured yet');
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId()}:${keySecret()}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(502, json?.error?.description || 'Payment gateway error');
  return json;
};

const createOrder = ({ amount, receipt, notes }) => call('POST', '/orders', { amount: Math.round(amount * 100), currency: 'INR', receipt, notes });
const fetchOrder = (id) => call('GET', `/orders/${id}`);
const fetchPayment = (id) => call('GET', `/payments/${id}`);

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Signature the checkout returns to the app: HMAC_SHA256(order_id|payment_id, secret) */
const verifyCheckoutSignature = (orderId, paymentId, signature) =>
  safeEqual(crypto.createHmac('sha256', keySecret()).update(`${orderId}|${paymentId}`).digest('hex'), signature);

/** Webhook signature: HMAC_SHA256(raw body, webhook secret) */
const verifyWebhookSignature = (rawBody, signature) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
  if (!secret) return false;
  return safeEqual(crypto.createHmac('sha256', secret).update(rawBody).digest('hex'), signature);
};

/**
 * Apply a Razorpay payment entity to our record. Idempotent: the checkout verify call and the webhook
 * can both arrive (in any order) and the student's fee is credited exactly once.
 */
const settle = async (rzp) => {
  const gp = await M.GatewayPayment.findOne({ orderId: rzp.order_id });
  if (!gp) return null;

  gp.paymentId = rzp.id;
  gp.method = rzp.method || gp.method;
  gp.emi = !!rzp.emi_plan || rzp.method === 'emi';
  gp.cardNetwork = rzp.card?.network || gp.cardNetwork;
  gp.cardType = rzp.card?.type || gp.cardType;
  gp.cardLast4 = rzp.card?.last4 || gp.cardLast4;
  gp.bank = rzp.bank || gp.bank;
  gp.wallet = rzp.wallet || gp.wallet;
  gp.vpa = rzp.vpa || gp.vpa;
  if (typeof rzp.fee === 'number') gp.gatewayFee = rzp.fee / 100;
  if (typeof rzp.tax === 'number') gp.gatewayTax = rzp.tax / 100;

  if (rzp.status === 'captured') {
    // a stored amount that disagrees with what was actually charged must never credit the fee
    if (Math.round(gp.amount * 100) !== rzp.amount) throw new ApiError(409, 'Paid amount does not match the order');
    gp.status = gp.status === 'refunded' ? 'refunded' : 'paid';
    gp.paidAt = gp.paidAt || new Date((rzp.created_at || Date.now() / 1000) * 1000);
    if (!gp.settled) {
      // claim the settlement atomically so two concurrent callers cannot both credit the fee
      const claimed = await M.GatewayPayment.findOneAndUpdate({ _id: gp._id, settled: false }, { settled: true });
      if (claimed) {
        // money really received is always recorded (allowOver), atomically; anything above the balance is flagged
        const before = await M.Fee.findById(gp.fee).select('dueAmount');
        if (before) {
          if (gp.amount > before.dueAmount) {
            console.warn(`Razorpay overpayment: order ${gp.orderId} paid ${gp.amount}, fee ${gp.fee} balance was ${before.dueAmount}. Refund or adjust the difference.`);
          }
          await creditFee(gp.fee, {
            amount: gp.amount,
            date: gp.paidAt,
            mode: 'online',
            reference: rzp.id,
            note: `Razorpay · ${[gp.method, gp.cardNetwork && `${gp.cardNetwork} ****${gp.cardLast4}`, gp.bank, gp.vpa].filter(Boolean).join(' · ')}`,
          }, { allowOver: true });
        }
        gp.settled = true;
      }
    }
  } else if (rzp.status === 'failed' && gp.status === 'created') {
    gp.status = 'failed';
    gp.errorDescription = rzp.error_description;
  }
  await gp.save();
  return gp;
};

module.exports = { enabled, keyId, createOrder, fetchOrder, fetchPayment, verifyCheckoutSignature, verifyWebhookSignature, settle };
