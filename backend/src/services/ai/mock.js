const { AIError } = require('./errors');

/** Offline stand-in used for tests (provider "mock"). Special words in the last message trigger error paths. */
module.exports = async function mock({ messages, json }) {
  const last = messages[messages.length - 1]?.text || '';
  if (/__quota__/.test(last)) throw new AIError('quota', 'mock daily quota', { retryAfter: 3600 });
  if (/__rate__/.test(last)) throw new AIError('rate_limit', 'mock rate limit', { retryAfter: 30 });
  if (/__down__/.test(last)) throw new AIError('unavailable', 'mock down');
  const inputTokens = Math.ceil(last.length / 4);
  if (json) {
    const n = Number(/(\d+) multiple-choice/.exec(last)?.[1] || 3);
    const qs = Array.from({ length: n }, (_, i) => ({ question: `Mock question ${i + 1}?`, options: ['A', 'B', 'C', 'D'], correctIndex: i % 4, explanation: 'Mock explanation.' }));
    return { text: JSON.stringify(qs), usage: { inputTokens, outputTokens: 120 } };
  }
  return { text: `Mock tutor answer. Context seen: ${/INSTITUTE CONTEXT/.test(messages[0]?.text + (last || '')) ? 'yes' : 'no'}.`, usage: { inputTokens, outputTokens: 30 } };
};
