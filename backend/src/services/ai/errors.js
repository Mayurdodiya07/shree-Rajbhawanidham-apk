/**
 * Normalised AI failure. `code` decides what the student sees:
 *  quota        daily / free-tier quota used up      -> try again later
 *  rate_limit   too many requests right now          -> try again in a minute
 *  unavailable  provider is down or timed out        -> try again later
 *  blocked      provider refused the content         -> rephrase
 *  config       key missing / rejected               -> admin must fix (never shown in detail to students)
 *  bad_response provider answered but not usably     -> try again
 */
class AIError extends Error {
  constructor(code, message, { retryAfter, status } = {}) {
    super(message);
    this.code = code;
    this.retryAfter = retryAfter;
    this.status = status;
  }
}

module.exports = { AIError };
