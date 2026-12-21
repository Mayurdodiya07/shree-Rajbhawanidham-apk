const { friendly } = require('../services/aiTutor');

const STATUS = { quota: 429, global_limit: 429, limit_daily: 429, limit_month: 429, rate_limit: 429, busy: 429, unavailable: 503, config: 503, blocked: 422, bad_response: 502, bad_request: 400, disabled: 403 };

/** Friendly JSON for any AI failure: students never see provider messages or keys */
const sendAiError = (res, e) => {
  const code = e.code || 'unavailable';
  if (code === 'config') console.error('AI configuration problem:', e.message);
  res.status(STATUS[code] || 503).json({ success: false, code, message: code === 'bad_request' ? e.message : friendly(code), retryAfter: e.retryAfter });
};

module.exports = { sendAiError };
