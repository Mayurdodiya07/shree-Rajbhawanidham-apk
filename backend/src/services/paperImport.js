const path = require('path');
const zlib = require('zlib');
const { AIError } = require('./ai');
const { runLogged, getSettings } = require('./aiTutor');

/**
 * Question paper import: the admin uploads a paper (PDF, photos / scans, Word, PowerPoint or text) and optionally an
 * answer key / solution file, and the AI turns it into single-correct MCQs with their answer and explanation.
 * Nothing is saved here - the admin reviews every question first.
 */

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
// Gujarati / Hindi option labels used in printed papers
const LOCAL_LETTERS = { 'અ': 'A', 'બ': 'B', 'ક': 'C', 'ડ': 'D', 'इ': 'E', 'अ': 'A', 'ब': 'B', 'क': 'C', 'ड': 'D' };

const INLINE = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.heic': 'image/heic', '.heif': 'image/heif' };
const TEXT = new Set(['.txt', '.csv', '.md']);
const OFFICE = new Set(['.docx', '.pptx']);
const IMPORT_EXT = new Set([...Object.keys(INLINE), ...TEXT, ...OFFICE]);

/** Gemini accepts about 20 MB per request including base64 overhead; stay well under it */
const MAX_INLINE_PER_CALL = 13 * 1024 * 1024;

/* ---------- reading Word / PowerPoint without extra libraries (they are zip files of XML) ---------- */

const unzip = (buf) => {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let n = 0; n < count && buf.readUInt32LE(p) === 0x02014b50; n += 1) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out[name] = () => (method === 8 ? zlib.inflateRawSync(raw) : raw);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
};

const xmlText = (xml, para, run) =>
  xml
    .replace(/<w:tab\/>|<a:tab\/>/g, '\t')
    .replace(/<w:br\/>|<a:br\/>/g, '\n')
    .replace(new RegExp(`</${para}>`, 'g'), '\n')
    .replace(run ? /<(?!\/?a:t[ >])[^>]+>/g : /<[^>]+>/g, '')
    .replace(/<\/?a:t[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const officeText = (buf, ext) => {
  const z = unzip(buf);
  if (ext === '.docx') {
    if (!z['word/document.xml']) throw new Error('no document');
    return xmlText(z['word/document.xml']().toString('utf8'), 'w:p');
  }
  const slides = Object.keys(z)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)[1]) - Number(/(\d+)\.xml$/.exec(b)[1]));
  return slides.map((k, i) => `--- Slide ${i + 1} ---\n${xmlText(z[k]().toString('utf8'), 'a:p', true)}`).join('\n\n');
};

/** multer file -> { kind:'inline', mimeType, data, size } or { kind:'text', text } */
const toPart = (file) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (INLINE[ext]) return { kind: 'inline', name: file.originalname, mimeType: INLINE[ext], data: file.buffer.toString('base64'), size: file.size };
  if (TEXT.has(ext)) return { kind: 'text', name: file.originalname, text: file.buffer.toString('utf8') };
  if (OFFICE.has(ext)) {
    try {
      return { kind: 'text', name: file.originalname, text: officeText(file.buffer, ext) };
    } catch {
      throw new AIError('bad_request', `Could not read "${file.originalname}". Save it as PDF and upload again.`);
    }
  }
  throw new AIError('bad_request', `"${file.originalname}" is not supported. Use PDF, JPG, PNG, WEBP, Word (.docx), PowerPoint (.pptx) or TXT.`);
};

/* ---------- typed answer keys like "1-A 2-D 3) C 4:(B)" ---------- */

const parseKeyText = (s) => {
  const map = new Map();
  const re = /(?:^|[\s,;|])(\d{1,3})[ \t]*[).:\-=→][ \t]*\(?([A-Fa-fઅબકડअबकड])\)?(?=$|[\s,;|.])/g;
  let m;
  while ((m = re.exec(String(s || '')))) {
    const letter = LOCAL_LETTERS[m[2]] || m[2].toUpperCase();
    map.set(Number(m[1]), LETTERS.indexOf(letter));
  }
  return map;
};

/* ---------- AI prompt + cleaning ---------- */

const LANG_NAME = { en: 'English', gu: 'Gujarati', hi: 'Hindi' };

const prompt = ({ language, hasKey, keyText, textBlocks }) => `You are converting an exam question paper into an online objective test for GPSC aspirants.

The attached material contains the QUESTION PAPER${hasKey ? ' and also an ANSWER KEY / SOLUTION document' : ''}.
It may be a clean paper with options, a paper with answers marked, or a "detailed solution" document that lists each question's statements, the correct answer and an explanation.

Extract EVERY question, in the printed order, as a single-correct multiple choice question.

Rules:
1. "question": the full question as printed, in the paper's own language${language ? ` (the paper should be in ${LANG_NAME[language]})` : ''}. Do NOT translate and do NOT add English lines to a non-English paper. Keep statements / items / pairs on separate lines using "\n".
   The student must be able to answer from the question alone, and the question must NEVER reveal the answer:
   - If only a topic heading is printed (solution documents), write a proper stem in the paper's language (e.g. Gujarati "નીચેના વિધાનો ધ્યાનમાં લો:" ... "ઉપરોક્ત પૈકી કયું/કયા વિધાન સાચું/સાચાં છે?"), then list the statements WITHOUT "(સાચું)/(ખોટું)/(True)/(False)" marks and without the solution's reasoning.
   - Chronology / order questions: list the events WITHOUT dates, each under its ORIGINAL item number. Solutions often list events in the correct order with the original number in brackets, e.g. "1. Champaran (2) ... 2. Ahmedabad (1)" means item 1 = Ahmedabad and item 2 = Champaran; the numbering must make the printed correct option true. Match-the-following: list both columns. "Find the incorrect statement" questions: keep that wording.
2. "options": the answer choices WITHOUT their labels ("(A)", "A.", "(અ)" etc. removed), in printed order.
3. If the options are not printed (common in solution documents), make EXACTLY 4 standard options for that style in the paper's language (statements: e.g. "ફક્ત 1 અને 2", "ફક્ત 2 અને 3", "ફક્ત 1 અને 3", "1, 2 અને 3"), all different, with the printed correct answer at its printed letter. Set "optionsInferred": true for such questions.
4. "answer": the letter (A-F) of the correct option taken from the paper, the answer key or the solution. Never guess: if the material does not give the answer, use null.
5. "explanation": the solution / explanation from the material if present (statement-wise analysis with True/False reasons, extra exam points), in the paper's language, using "\n" between points. If none is given, return "".
6. "no": the printed question number.
7. Copy characters faithfully. Use only the paper's script, English letters, digits and normal punctuation - never characters from other scripts.
8. Skip instructions, headers, footers, page numbers and logos. Do not invent questions.
${keyText ? `\nTyped answer key from the admin (use it for the answers):\n${keyText}\n` : ''}${textBlocks}
Return ONLY JSON: {"language": "gu" | "en" | "hi", "title": string (paper title if printed, else ""), "questions": [{"no": number, "question": string, "options": [string], "answer": "A" | "B" | "C" | "D" | "E" | "F" | null, "explanation": string, "optionsInferred": boolean}]}`;

/** When the answer was cut off (very long paper), keep every question that finished */
const salvage = (text) => {
  const raw = text.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  try {
    return { data: JSON.parse(raw), cut: false };
  } catch {
    const start = raw.indexOf('[', raw.indexOf('"questions"'));
    if (start < 0) return { data: null, cut: true };
    for (let end = raw.lastIndexOf('}'); end > start; end = raw.lastIndexOf('}', end - 1)) {
      try {
        const questions = JSON.parse(`${raw.slice(start, end + 1)}]`);
        const lang = /"language"\s*:\s*"(\w+)"/.exec(raw);
        const title = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw);
        return { data: { language: lang && lang[1], title: title ? JSON.parse(`"${title[1]}"`) : '', questions }, cut: true };
      } catch {
        /* try the previous closing brace */
      }
    }
    return { data: null, cut: true };
  }
};

const LABEL = /^\s*(?:\(?\s*(?:[A-Fa-f]|[ઍ-૯અબકડ]|[अबकड]|[1-6]|i{1,3}|iv|v|vi)\s*[).:\]]|\[\s*[A-Fa-f]\s*\])\s*/;
/** letters from scripts that never appear in a Gujarati / Hindi / English paper (a sign the PDF text was misread) */
const ODD = /[Ѐ-ԯ֐-ۿঀ-੿଀-෿฀-࿿぀-ヿ㐀-鿿가-힯]/;
/**
 * Indian scripts share one Unicode layout (same offset = same letter), so a stray Kannada / Bengali / Malayalam... letter
 * inside a Gujarati word is moved back to the Gujarati block (Devanagari for Hindi papers). Script-specific signs
 * (offset 0x70+) are left alone and stay flagged.
 */
const repairScript = (text, lang) => {
  const target = lang === 'gu' ? 0x0a80 : lang === 'hi' ? 0x0900 : 0;
  if (!target || !text) return text;
  return text.replace(/[ঀ-ൿ]/g, (ch) => {
    const cp = ch.codePointAt(0);
    const off = cp & 0x7f;
    if (cp - off === target || off >= 0x70) return ch;
    return String.fromCodePoint(target + off);
  });
};
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/\r/g, '').trim();

const cleanQuestion = (q, i, keyMap, lang) => {
  const fix = (v) => repairScript(str(v), lang);
  const question = fix(q.question);
  const options = (Array.isArray(q.options) ? q.options : []).map((o) => fix(o).replace(LABEL, '').trim()).filter(Boolean).slice(0, 6);
  const explanation = fix(q.explanation);
  if (!question || options.length < 2) return null;
  const no = Number.isInteger(Number(q.no)) && Number(q.no) > 0 ? Number(q.no) : i + 1;
  let correctIndex = null;
  const letter = LOCAL_LETTERS[str(q.answer)] || str(q.answer).replace(/[()\s.]/g, '').toUpperCase();
  if (LETTERS.includes(letter)) correctIndex = LETTERS.indexOf(letter);
  else if (letter) {
    const hit = options.findIndex((o) => o.toLowerCase() === str(q.answer).toLowerCase());
    if (hit >= 0) correctIndex = hit;
  }
  if (keyMap.has(no)) correctIndex = keyMap.get(no); // the admin's typed key always wins
  if (correctIndex != null && correctIndex >= options.length) correctIndex = null;
  const issues = [];
  if (correctIndex == null) issues.push('no_answer');
  if (q.optionsInferred) issues.push('options_inferred');
  if (ODD.test([question, ...options, explanation].join(' '))) issues.push('odd_text');
  return { no, question, options, correctIndex, explanation, issues };
};

/** Groups inline files so one request stays under the size limit; text parts are tiny and go with the first group */
const groupInline = (parts) => {
  const groups = [];
  let cur = [];
  let size = 0;
  for (const p of parts) {
    if (p.size > MAX_INLINE_PER_CALL) throw new AIError('bad_request', `"${p.name}" is too large (${Math.round(p.size / 1048576)} MB). Compress it or split it into smaller files (max 13 MB each).`);
    if (cur.length && size + p.size > MAX_INLINE_PER_CALL) {
      groups.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(p);
    size += p.size;
  }
  if (cur.length) groups.push(cur);
  return groups;
};

/**
 * @param files      question paper files (multer memory files)
 * @param keyFiles   optional answer key / solution files
 * @param keyText    optional typed key, e.g. "1-A 2-D 3-C"
 * @param language   '', 'en', 'gu' or 'hi' (expected paper language)
 */
const extractPaper = async ({ user, files, keyFiles = [], keyText = '', language = '' }) => {
  if (!files.length && !keyFiles.length) throw new AIError('bad_request', 'Upload the question paper file');
  const s = await getSettings();
  if (s.provider !== 'mock' && !process.env.GEMINI_API_KEY) throw new AIError('bad_request', 'AI key is not set on the server. Add GEMINI_API_KEY to backend/.env and restart the backend.');

  const paper = files.map(toPart);
  const key = keyFiles.map(toPart);
  const keyInline = key.filter((p) => p.kind === 'inline');
  const keyInlineSize = keyInline.reduce((n, p) => n + p.size, 0);
  if (keyInlineSize > MAX_INLINE_PER_CALL / 2) throw new AIError('bad_request', 'The answer key file is too large. Upload a smaller key (or type the key) and try again.');

  const textOf = (parts, label) => parts.filter((p) => p.kind === 'text').map((p) => `\n===== ${label}: ${p.name} =====\n${p.text.slice(0, 200000)}\n`).join('');
  const keyTextBlocks = textOf(key, 'ANSWER KEY / SOLUTION');
  const paperText = textOf(paper, 'QUESTION PAPER');
  const inlineGroups = groupInline(paper.filter((p) => p.kind === 'inline'));
  // a paper given only as an answer key / solution file still works: the solution is then the paper
  const calls = inlineGroups.length ? inlineGroups.map((g, i) => ({ inline: g, text: i === 0 ? paperText : '' })) : [{ inline: [], text: paperText }];
  if (calls.length === 1 && !calls[0].inline.length && !calls[0].text.trim() && !key.length) throw new AIError('bad_request', 'The uploaded file is empty');

  const keyMap = parseKeyText(keyText);
  const all = [];
  const warnings = [];
  let detected = '';
  let title = '';

  for (let c = 0; c < calls.length; c += 1) {
    const call = calls[c];
    const out = await runLogged(
      { user: user._id, kind: 'admin_import' },
      {
        system: 'You extract exam questions from documents into strict JSON. You copy text faithfully and never invent answers.',
        messages: [{ role: 'user', files: [...call.inline, ...keyInline].map((p) => ({ mimeType: p.mimeType, data: p.data })), text: prompt({ language, hasKey: key.length > 0 || !!keyText, keyText: str(keyText).slice(0, 5000), textBlocks: call.text + keyTextBlocks }) }],
        json: true,
        maxOutputTokens: 65536,
        temperature: 0.1,
        timeoutMs: 240000,
      }
    );
    const { data, cut } = salvage(out.text);
    if (!data || !Array.isArray(data.questions)) throw new AIError('bad_response', 'The AI could not read questions from this file');
    if (cut || out.finishReason === 'MAX_TOKENS') warnings.push('cut');
    detected = detected || (['en', 'gu', 'hi'].includes(data.language) ? data.language : '');
    title = title || str(data.title);
    const lang = language || detected;
    data.questions.forEach((q, i) => {
      const clean = cleanQuestion(q, all.length + i, keyMap, lang);
      if (clean) all.push(clean);
    });
  }

  if (!all.length) throw new AIError('bad_response', 'No objective questions were found in this file');
  // the same question can appear twice when a solution file is also sent with the paper split into parts
  const seen = new Set();
  const questions = all.filter((q) => {
    const k = `${q.no}|${q.question.slice(0, 60)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { language: language || detected || 'gu', title, questions, warnings: [...new Set(warnings)] };
};

module.exports = { extractPaper, parseKeyText, repairScript, IMPORT_EXT };
