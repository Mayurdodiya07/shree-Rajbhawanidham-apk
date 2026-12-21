const { AIError } = require('./errors');

/**
 * Provider registry. Add a provider (e.g. Groq) by writing a function with the same shape
 * `({ system, messages:[{role,text}], json, maxOutputTokens, temperature, model }) => { text, usage:{inputTokens,outputTokens} }`
 * and listing it here; the admin then picks it in the AI settings. Nothing switches providers automatically.
 */
const PROVIDERS = {
  gemini: require('./gemini'),
  mock: require('./mock'),
};

const generate = (provider, opts) => {
  const fn = PROVIDERS[provider];
  if (!fn) return Promise.reject(new AIError('config', `Unknown AI provider "${provider}"`));
  return fn(opts);
};

module.exports = { generate, providers: Object.keys(PROVIDERS), AIError };
