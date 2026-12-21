const { AIError } = require('./errors');

/**
 * Google Gemini through the Gemini Developer API (Google AI Studio key).
 * The key comes only from the backend environment (GEMINI_API_KEY). Only the model the admin chose is ever called -
 * there is no fallback to another or a paid model.
 */
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const parseRetry = (data) => {
  const info = (data?.error?.details || []).find((d) => String(d['@type'] || '').includes('RetryInfo'));
  const m = /(\d+(?:\.\d+)?)s/.exec(info?.retryDelay || '');
  return m ? Math.ceil(Number(m[1])) : undefined;
};

module.exports = async function gemini({ system, messages, json = false, maxOutputTokens = 800, temperature = 0.4, model, timeoutMs = 30000 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AIError('config', 'GEMINI_API_KEY is not set on the server');

  const generationConfig = { maxOutputTokens, temperature };
  if (json) generationConfig.responseMimeType = 'application/json';
  // 2.5 models "think" by default, which burns free quota; tutoring does not need it
  if (/gemini-2\.5/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    // a message may carry files (PDF / images) as { mimeType, data: base64 } - sent inline, before the text
    contents: messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [...(m.files || []).map((f) => ({ inlineData: { mimeType: f.mimeType, data: f.data } })), { text: m.text }],
    })),
    generationConfig,
  };

  let res;
  try {
    res = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new AIError('unavailable', e.name === 'TimeoutError' ? 'The AI service took too long to answer' : 'Could not reach the AI service');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    const status = data?.error?.status || '';
    if (res.status === 429 || status === 'RESOURCE_EXHAUSTED') {
      const perDay = /per.?day|daily/i.test(msg);
      throw new AIError(perDay ? 'quota' : 'rate_limit', msg, { retryAfter: parseRetry(data), status: res.status });
    }
    // 404 = this model was retired or is not offered to this key: let the caller move on to the next free model
    if (res.status === 404) throw new AIError('unavailable', msg, { status: 404 });
    if ([500, 502, 503, 504].includes(res.status)) throw new AIError('unavailable', msg, { status: res.status });
    if ([400, 401, 403].includes(res.status) && /api key|permission|not found|billing|unauthor/i.test(msg)) throw new AIError('config', msg, { status: res.status });
    throw new AIError('bad_response', msg, { status: res.status });
  }

  if (data.promptFeedback?.blockReason) throw new AIError('blocked', `Blocked: ${data.promptFeedback.blockReason}`);
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text || '').join('').trim();
  if (!text) throw new AIError(cand?.finishReason === 'SAFETY' ? 'blocked' : 'bad_response', `Empty answer (${cand?.finishReason || 'no candidate'})`);
  const u = data.usageMetadata || {};
  return { text, finishReason: cand?.finishReason, usage: { inputTokens: u.promptTokenCount || 0, outputTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) } };
};
